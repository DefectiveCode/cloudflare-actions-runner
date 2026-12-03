import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { and, eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/durable-sqlite';
import { timingSafeEqual } from 'node:crypto';
import { maximumPassword, minimumPassword } from '../lib/claim';
import { authPath, sessionCookie, signInPath } from '../lib/session';
import * as schema from './auth-schema';
import { isClaimed } from './team';

const sessionSeconds = 7 * 24 * 60 * 60;

const iterations = 100_000;
const attemptWindowSeconds = 15 * 60;
const attemptLimit = 5;
const encoder = new TextEncoder();

export type Database = ReturnType<typeof drizzle>;

export type GitHubCredentials = { clientId: string; clientSecret: string };

type Options = {
    db: Database;
    baseURL: string;
    secret: string;
    github?: GitHubCredentials;
    consumeSetupCode: (code: string) => boolean;
};

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

async function hashPassword(password: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return `${salt.toHex()}:${(await derive(password, salt)).toHex()}`;
}

async function verifyPassword({ hash, password }: { hash: string; password: string }) {
    const [salt, expected] = hash.split(':');
    return timingSafeEqual(await derive(password, Uint8Array.fromHex(salt)), Uint8Array.fromHex(expected));
}

const accountOf = (db: Database, userId: string, providerId: string) =>
    db
        .select({ id: schema.account.id })
        .from(schema.account)
        .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, providerId)))
        .all().length > 0;

const withoutTokens = { accessToken: null, refreshToken: null, idToken: null };

function applyInvite(db: Database, { providerId, accountId, userId }: { providerId: string; accountId: string; userId: string }) {
    if (providerId !== 'github') return;
    const [invited] = db.delete(schema.invite).where(eq(schema.invite.githubId, accountId)).returning().all();
    if (invited && !accountOf(db, userId, 'credential')) db.update(schema.user).set({ role: invited.role }).where(eq(schema.user.id, userId)).run();
}

const githubProvider = (credentials: GitHubCredentials) => ({
    ...credentials,
    mapProfileToUser: ({ id, login }: { id: string | number; login: string }) => ({
        name: login,
        email: `${id}@github.invalid`,
        emailVerified: false,
    }),
});

export function createAuth({ db, baseURL, secret, github, consumeSetupCode }: Options) {
    return betterAuth({
        baseURL,
        secret,
        database: drizzleAdapter(db, { provider: 'sqlite', schema, transaction: false }),
        emailAndPassword: {
            enabled: true,
            autoSignIn: true,
            minPasswordLength: minimumPassword,
            maxPasswordLength: maximumPassword,
            password: { hash: hashPassword, verify: verifyPassword },
        },
        socialProviders: github ? { github: githubProvider(github) } : {},
        account: {
            updateAccountOnSignIn: false,
            accountLinking: {
                trustedProviders: ['github'],
                allowDifferentEmails: true,
                disableImplicitLinking: true,
                updateUserInfoOnLink: true,
            },
        },
        user: {
            additionalFields: { role: { type: 'string', input: false, defaultValue: 'viewer' } },
            validateUserInfo: ({ user, source }) => {
                if (source.method !== 'oauth') return;
                if (source.action === 'link-account' && accountOf(db, user.id!, 'github')) return { error: 'github_already_linked' };
                if (source.action !== 'create-user') return;
                const githubId = String(source.oauth!.profile!.id);
                const invited = db.select().from(schema.invite).where(eq(schema.invite.githubId, githubId)).all().length;
                if (!invited) return { error: 'not_invited' };
            },
        },
        databaseHooks: {
            user: {
                create: {
                    before: async (user, context) => {
                        if (context?.path !== '/sign-up/email') return { data: user };
                        if (isClaimed(db)) throw new APIError('FORBIDDEN', { message: 'This installation is already claimed.' });
                        return { data: { ...user, role: 'admin' } };
                    },
                },
            },
            account: {
                create: {
                    before: async (account) => ({ data: { ...account, ...withoutTokens } }),
                    after: async (account) => applyInvite(db, account),
                },
            },
        },
        session: { expiresIn: sessionSeconds, disableSessionRefresh: true, cookieCache: { enabled: false } },
        disabledPaths: ['/update-user', '/update-session', '/unlink-account', '/get-access-token', '/refresh-token', '/account-info'],
        onAPIError: { errorURL: `${baseURL}${signInPath}` },
        advanced: {
            useSecureCookies: false,
            defaultCookieAttributes: { secure: true },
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
                '/change-password': { window: attemptWindowSeconds, max: attemptLimit },
            },
        },
        basePath: authPath,
        hooks: {
            before: createAuthMiddleware(async (context) => {
                if (context.path !== '/sign-up/email') return;
                const code = typeof context.body?.setupCode === 'string' ? context.body.setupCode : '';
                if (!consumeSetupCode(code)) throw new APIError('FORBIDDEN', { message: 'That setup code is not valid.' });
            }),
        },
    });
}
