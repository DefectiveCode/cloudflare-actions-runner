import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { GithubProfile } from 'better-auth/social-providers';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/durable-sqlite';
import { authPath, claimCookie, sessionCookie, signInPath } from '../lib/session';
import * as schema from './auth-schema';
import { takeClaim } from './claim';
import { readSignedInUser } from './github';
import { isClaimed } from './team';

const sessionSeconds = 7 * 24 * 60 * 60;
const placeholderDomain = '@github.invalid';

export type Database = ReturnType<typeof drizzle>;

export type GitHubCredentials = { clientId: string; clientSecret: string };

type Options = { db: Database; baseURL: string; secret: string; github?: GitHubCredentials };

const withoutTokens = { accessToken: null, refreshToken: null, idToken: null };

const githubProvider = (credentials: GitHubCredentials) => ({
    ...credentials,
    overrideUserInfoOnSignIn: true,
    getUserInfo: async ({ accessToken }: { accessToken?: string }) => {
        const { profile, contactEmail } = await readSignedInUser(accessToken!);
        const user = {
            name: profile.login,
            email: `${profile.id}${placeholderDomain}`,
            image: profile.avatar_url,
            emailVerified: false,
            ...(contactEmail === undefined ? {} : { contactEmail }),
        };
        return { user, data: profile as unknown as GithubProfile };
    },
});

function admittedRole(db: Database, email: string, claimToken: string) {
    if (!isClaimed(db)) return takeClaim(db, claimToken) ? 'admin' : null;
    const githubId = email.slice(0, -placeholderDomain.length);
    const [invited] = db.select({ role: schema.invite.role }).from(schema.invite).where(eq(schema.invite.githubId, githubId)).all();
    return invited?.role ?? null;
}

export function createAuth({ db, baseURL, secret, github }: Options) {
    return betterAuth({
        baseURL,
        basePath: authPath,
        secret,
        database: drizzleAdapter(db, { provider: 'sqlite', schema, transaction: false }),
        socialProviders: github ? { github: githubProvider(github) } : {},
        account: { updateAccountOnSignIn: false, accountLinking: { enabled: false } },
        user: {
            additionalFields: {
                role: { type: 'string', input: false, defaultValue: 'viewer' },
                contactEmail: { type: 'string', required: false, returned: false },
            },
        },
        databaseHooks: {
            user: {
                create: {
                    before: async (user, context) => {
                        const role = admittedRole(db, user.email, context?.getCookie(claimCookie) ?? '');
                        if (!role) throw new APIError('FORBIDDEN', { code: 'not_invited', message: 'You have not been invited.' });
                        return { data: { ...user, role } };
                    },
                },
            },
            account: {
                create: {
                    before: async (account) => ({ data: { ...account, ...withoutTokens } }),
                    after: async ({ accountId }) => {
                        db.delete(schema.invite).where(eq(schema.invite.githubId, accountId)).run();
                    },
                },
            },
        },
        session: { expiresIn: sessionSeconds, disableSessionRefresh: true, cookieCache: { enabled: false } },
        disabledPaths: ['/update-user', '/update-session', '/link-social', '/unlink-account', '/get-access-token', '/refresh-token', '/account-info'],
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
        rateLimit: { enabled: true, storage: 'database' },
    });
}
