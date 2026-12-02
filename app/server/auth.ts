import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import { sessionCookie } from '../lib/session';
import * as schema from './auth-schema';

export const sessionSeconds = 7 * 24 * 60 * 60;

const iterations = 100_000;
const attemptWindowSeconds = 15 * 60;
const attemptLimit = 5;
const encoder = new TextEncoder();

export type SetupGate = {
    consume(code: string): boolean;
    claimed(): boolean;
};

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return `${salt.toHex()}:${(await derive(password, salt)).toHex()}`;
}

export async function verifyPassword({ hash, password }: { hash: string; password: string }) {
    const [salt, expected] = hash.split(':');
    const actual = await derive(password, Uint8Array.fromHex(salt));
    return timingSafeEqual(actual, Uint8Array.fromHex(expected));
}

export const setupCodeHash = (code: string) => createHash('sha256').update(code.toUpperCase()).digest();

export function createAuth(db: DrizzleSqliteDODatabase<any>, secret: string, gate: SetupGate) {
    return betterAuth({
        secret,
        database: drizzleAdapter(db, { provider: 'sqlite', schema, transaction: false }),
        emailAndPassword: {
            enabled: true,
            autoSignIn: true,
            password: { hash: hashPassword, verify: verifyPassword },
        },
        session: { expiresIn: sessionSeconds, cookieCache: { enabled: false } },
        advanced: {
            useSecureCookies: false,
            ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
            cookies: {
                session_token: {
                    name: sessionCookie,
                    attributes: { secure: true, httpOnly: true, sameSite: 'lax', path: '/' },
                },
            },
        },
        rateLimit: {
            enabled: true,
            storage: 'database',
            customRules: {
                '/sign-in/email': { window: attemptWindowSeconds, max: attemptLimit },
                '/sign-up/email': { window: attemptWindowSeconds, max: attemptLimit },
            },
        },
        hooks: {
            before: createAuthMiddleware(async (ctx) => {
                if (ctx.path !== '/sign-up/email') return;
                const code = typeof ctx.body?.setupCode === 'string' ? ctx.body.setupCode : '';
                if (gate.claimed() || !gate.consume(code)) throw new APIError('FORBIDDEN', { message: 'That setup code is not valid.' });
            }),
        },
    });
}
