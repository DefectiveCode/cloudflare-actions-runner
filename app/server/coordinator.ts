import { DurableObject } from 'cloudflare:workers';
import type { Env } from './runner';

export const sessionSeconds = 7 * 24 * 60 * 60;

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeLifetimeMs = 24 * 60 * 60 * 1000;
const attemptWindowMs = 15 * 60 * 1000;
const attemptLimit = 5;
const iterations = 100_000;
const encoder = new TextEncoder();

type Owner = { hash: ArrayBuffer; salt: ArrayBuffer; iterations: number };

export type SignedIn = { token: string } | { error: 'refused' | 'limited' };

const digest = (value: string) => crypto.subtle.digest('SHA-256', encoder.encode(value));

async function derive(password: string, salt: BufferSource, rounds: number) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256);
}

function createSetupCode() {
    const characters = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => codeAlphabet[byte % codeAlphabet.length]).join('');
    return characters.match(/.{4}/g)!.join('-');
}

export class Coordinator extends DurableObject<Env> {
    protected issued?: { code: string; expiresAt: number };

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        ctx.storage.sql.exec(`
            CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), hash BLOB NOT NULL, salt BLOB NOT NULL, iterations INTEGER NOT NULL, created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS setup_code (hash BLOB PRIMARY KEY, expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (id BLOB PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
        `);
        if (env.RESET_OWNER === 'true') this.resetOwner(env.CF_VERSION_METADATA.id);
    }

    async setupCode() {
        if (this.owner()) return null;
        const now = Date.now();
        if (!this.issued || this.issued.expiresAt <= now) {
            const issued = { code: createSetupCode(), expiresAt: now + codeLifetimeMs };
            const hash = await digest(issued.code);
            this.ctx.storage.sql.exec('DELETE FROM setup_code WHERE expires_at <= ?', now);
            this.ctx.storage.sql.exec('INSERT INTO setup_code (hash, expires_at) VALUES (?, ?)', hash, issued.expiresAt);
            this.issued = issued;
        }
        return this.issued.code;
    }

    async claim(code: string, password: string, client: string): Promise<SignedIn> {
        const key = `claim:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const submitted = await digest(code.toUpperCase());
        const valid = this.ctx.storage.sql
            .exec<{ hash: ArrayBuffer }>('SELECT hash FROM setup_code WHERE expires_at > ?', Date.now())
            .toArray()
            .some(({ hash }) => crypto.subtle.timingSafeEqual(hash, submitted));
        if (!valid) return { error: 'refused' };

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await derive(password, salt, iterations);
        const claimed = this.ctx.storage.transactionSync(() => {
            if (this.owner()) return false;
            this.ctx.storage.sql.exec(
                'INSERT INTO owner (id, hash, salt, iterations, created_at) VALUES (1, ?, ?, ?, ?)',
                hash,
                salt,
                iterations,
                Date.now()
            );
            this.ctx.storage.sql.exec('DELETE FROM setup_code');
            this.ctx.storage.sql.exec('DELETE FROM attempts WHERE key = ?', key);
            return true;
        });
        if (!claimed) return { error: 'refused' };
        this.issued = undefined;
        return this.createSession();
    }

    async signIn(password: string, client: string): Promise<SignedIn> {
        const key = `sign-in:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const owner = this.owner();
        if (!owner || !crypto.subtle.timingSafeEqual(owner.hash, await derive(password, owner.salt, owner.iterations))) return { error: 'refused' };
        this.ctx.storage.sql.exec('DELETE FROM attempts WHERE key = ?', key);
        return this.createSession();
    }

    async session(token: string) {
        const id = await digest(token);
        return this.ctx.storage.sql.exec('SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?', id, Date.now()).toArray().length > 0;
    }

    async signOut(token: string) {
        this.ctx.storage.sql.exec('DELETE FROM sessions WHERE id = ?', await digest(token));
    }

    protected owner() {
        return this.ctx.storage.sql.exec<Owner>('SELECT hash, salt, iterations FROM owner').toArray()[0];
    }

    protected attempt(key: string) {
        const now = Date.now();
        const sql = this.ctx.storage.sql;
        sql.exec('DELETE FROM attempts WHERE at <= ?', now - attemptWindowMs);
        if (sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM attempts WHERE key = ?', key).one().total >= attemptLimit) return false;
        sql.exec('INSERT INTO attempts (key, at) VALUES (?, ?)', key, now);
        return true;
    }

    protected async createSession() {
        const token = crypto.getRandomValues(new Uint8Array(32)).toHex();
        const id = await digest(token);
        const now = Date.now();
        this.ctx.storage.sql.exec('DELETE FROM sessions WHERE expires_at <= ?', now);
        this.ctx.storage.sql.exec('INSERT INTO sessions (id, created_at, expires_at) VALUES (?, ?, ?)', id, now, now + sessionSeconds * 1000);
        return { token };
    }

    protected resetOwner(version: string) {
        const storage = this.ctx.storage;
        storage.transactionSync(() => {
            if (storage.kv.get('resetVersion') === version) return;
            for (const table of ['owner', 'setup_code', 'sessions', 'attempts']) storage.sql.exec(`DELETE FROM ${table}`);
            storage.kv.put('resetVersion', version);
        });
    }
}
