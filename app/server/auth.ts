import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState } from 'better-auth/api';
import type { GithubProfile } from 'better-auth/social-providers';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/durable-sqlite';
import { authPath, claimCookie, sessionCookie, signInPath, stateCookie } from '../lib/session';
import * as schema from './auth-schema';
import { claimId, takeClaim } from './claim';
import { readSignedInUser } from './github';
import { isClaimed } from './team';

const sessionSeconds = 7 * 24 * 60 * 60;
const placeholderDomain = '@github.invalid';

export type Database = ReturnType<typeof drizzle>;

export type GitHubCredentials = { clientId: string; clientSecret: string };

type Options = {
    db: Database;
    atomically: <T>(work: () => Promise<T>) => Promise<T>;
    baseURL: string;
    secret: string;
    github?: GitHubCredentials;
    signedIn: (userId: string) => void;
};

const passwordPaths = ['/sign-up/email', '/sign-in/email', '/change-password', '/verify-password', '/request-password-reset', '/reset-password'];

const unusedPaths = ['/update-user', '/update-session', '/link-social', '/unlink-account', '/get-access-token', '/refresh-token', '/account-info'];

const withoutTokens = { accessToken: null, refreshToken: null, idToken: null };

const hostCookie = (name: string) => ({ name, attributes: { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } }) as const;

const githubProvider = (credentials: GitHubCredentials) => ({
    ...credentials,
    overrideUserInfoOnSignIn: true,
    getUserInfo: async ({ accessToken }: { accessToken?: string }) => {
        const profile = await readSignedInUser(accessToken!);
        const user = {
            name: profile.login,
            email: `${profile.id}${placeholderDomain}`,
            image: profile.avatar_url,
            emailVerified: false,
            contactEmail: profile.email ?? null,
        };
        return { user, data: profile as unknown as GithubProfile };
    },
});

function claimedRole(db: Database, token: string, startedWith: unknown) {
    const id = claimId(db, token);
    return id && id === startedWith && takeClaim(db, token) ? ('admin' as const) : undefined;
}

const invitedRole = (db: Database, githubId: string) =>
    db.select({ role: schema.invite.role }).from(schema.invite).where(eq(schema.invite.githubId, githubId)).all()[0]?.role;

async function admit(db: Database, { accountId, userId }: { accountId: string; userId: string }, claimToken: string) {
    const flow = await getOAuthState();
    const role = isClaimed(db) ? invitedRole(db, accountId) : claimedRole(db, claimToken, flow?.serverContext?.claim);
    if (!role) throw new APIError('FORBIDDEN', { code: 'not_invited', message: 'You have not been invited.' });
    db.update(schema.user).set({ role }).where(eq(schema.user.id, userId)).run();
    db.delete(schema.invite).where(eq(schema.invite.githubId, accountId)).run();
}

function database(db: Database, atomically: Options['atomically']) {
    const adapterFor = drizzleAdapter(db, { provider: 'sqlite', schema, transaction: false });
    return (options: BetterAuthOptions) => {
        const adapter = adapterFor(options);
        const transaction: typeof adapter.transaction = (work) => atomically(() => work(adapter));
        return { ...adapter, transaction };
    };
}

export function createAuth({ db, atomically, baseURL, secret, github, signedIn }: Options) {
    return betterAuth({
        baseURL,
        basePath: authPath,
        secret,
        database: database(db, atomically),
        socialProviders: github ? { github: githubProvider(github) } : {},
        account: { updateAccountOnSignIn: false, accountLinking: { enabled: false } },
        user: {
            additionalFields: {
                role: { type: 'string', input: false, defaultValue: 'viewer' },
                contactEmail: { type: 'string', required: false, returned: false },
                timezone: { type: 'string', required: false, input: false },
            },
        },
        databaseHooks: {
            session: { create: { after: async ({ userId }) => signedIn(userId) } },
            account: {
                create: {
                    before: async (account, context) => {
                        await admit(db, account, context?.getCookie(claimCookie) ?? '');
                        return { data: { ...account, ...withoutTokens } };
                    },
                },
            },
        },
        hooks: {
            before: createAuthMiddleware(async (context) => {
                if (context.path !== '/sign-in/social') return;
                const claim = claimId(db, context.getCookie(claimCookie) ?? '');
                if (claim) await addOAuthServerContext({ claim });
            }),
        },
        session: { expiresIn: sessionSeconds, disableSessionRefresh: true, cookieCache: { enabled: false } },
        disabledPaths: [...passwordPaths, ...unusedPaths],
        onAPIError: { errorURL: `${baseURL}${signInPath}` },
        advanced: {
            useSecureCookies: false,
            defaultCookieAttributes: { secure: true },
            ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
            cookies: { session_token: hostCookie(sessionCookie), state: hostCookie(stateCookie) },
        },
        rateLimit: { enabled: true, storage: 'database' },
    });
}
