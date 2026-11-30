import { DurableObject } from 'cloudflare:workers';
import { timingSafeEqual } from 'node:crypto';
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
    protected issuedUntil = 0;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        ctx.storage.sql.exec(`
            CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), hash BLOB NOT NULL, salt BLOB NOT NULL, iterations INTEGER NOT NULL, created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS setup_code (hash BLOB PRIMARY KEY, expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (id BLOB PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS reset_versions (version TEXT PRIMARY KEY);
        `);
        if (env.RESET_OWNER === 'true') this.resetOwner(env.CF_VERSION_METADATA.id);
    }

    async issueSetupCode() {
        const claimed = Boolean(this.owner());
        const now = Date.now();
        if (claimed || this.issuedUntil > now) return { claimed, code: null };
        this.issuedUntil = now + codeLifetimeMs;
        return { claimed, code: await this.storeSetupCode() };
    }

    async requestSetupCode(client: string): Promise<{ code: string } | { error: 'refused' | 'limited' }> {
        if (this.owner()) return { error: 'refused' };
        if (!this.attempt(`code:${client}`)) return { error: 'limited' };
        return { code: await this.storeSetupCode() };
    }

    async claim(code: string, password: string, client: string): Promise<SignedIn> {
        const key = `claim:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const submitted = await digest(code.toUpperCase());
        const matches = () =>
            this.ctx.storage.sql
                .exec<{ hash: ArrayBuffer }>('SELECT hash FROM setup_code WHERE expires_at > ?', Date.now())
                .toArray()
                .some((row) => timingSafeEqual(new Uint8Array(row.hash), new Uint8Array(submitted)));
        if (!matches()) return { error: 'refused' };

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await derive(password, salt, iterations);
        const claimed = this.ctx.storage.transactionSync(() => {
            if (this.owner() || !matches()) return false;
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
        return this.createSession();
    }

    async signIn(password: string, client: string): Promise<SignedIn> {
        const key = `sign-in:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const owner = this.owner();
        if (!owner || !timingSafeEqual(new Uint8Array(owner.hash), new Uint8Array(await derive(password, owner.salt, owner.iterations))))
            return { error: 'refused' };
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

    protected async storeSetupCode() {
        const code = createSetupCode();
        const hash = await digest(code);
        const now = Date.now();
        this.ctx.storage.sql.exec('DELETE FROM setup_code WHERE expires_at <= ?', now);
        this.ctx.storage.sql.exec('INSERT INTO setup_code (hash, expires_at) VALUES (?, ?)', hash, now + codeLifetimeMs);
        return code;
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
            const recorded = storage.sql.exec('INSERT INTO reset_versions (version) VALUES (?) ON CONFLICT DO NOTHING RETURNING version', version);
            if (!recorded.toArray().length) return;
            for (const table of ['owner', 'setup_code', 'sessions', 'attempts']) storage.sql.exec(`DELETE FROM ${table}`);
        });
    }
}
