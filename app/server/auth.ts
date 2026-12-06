import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState } from 'better-auth/api';
import type { GithubProfile } from 'better-auth/social-providers';
import { and, eq } from 'drizzle-orm';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { drizzle } from 'drizzle-orm/durable-sqlite';
import { authPath, claimCookie, sessionCookie, signInPath, stateCookie } from '../lib/session';
import type { MemberSignIn, Role } from '../lib/team';
import * as schema from './auth-schema';
import { claimId, takeClaim } from './claim';
import { readSignedInUser, type Membership } from './github';
import { isClaimed, removeMember } from './team';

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
    organization: Organization;
    signedIn: (userId: string) => void;
};

export type Organization = { signIn: () => MemberSignIn; membership: (login: string) => Promise<Membership> };

type Verdicts = Map<string, Membership>;

const verdicts = new AsyncLocalStorage<Verdicts>();

const passwordPaths = ['/sign-up/email', '/sign-in/email', '/change-password', '/verify-password', '/request-password-reset', '/reset-password'];

const unusedPaths = ['/update-user', '/update-session', '/link-social', '/unlink-account', '/get-access-token', '/refresh-token', '/account-info'];

const withoutTokens = { accessToken: null, refreshToken: null, idToken: null };

const hostCookie = (name: string) => ({ name, attributes: { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } }) as const;

const notInvited = () => new APIError('FORBIDDEN', { code: 'not_invited', message: 'You have not been invited.' });

const githubProvider = (credentials: GitHubCredentials, vet: (profile: { id: number | bigint; login: string }) => Promise<void>) => ({
    ...credentials,
    overrideUserInfoOnSignIn: true,
    getUserInfo: async ({ accessToken }: { accessToken?: string }) => {
        const profile = await readSignedInUser(accessToken!);
        await vet(profile);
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

async function vet(db: Database, organization: Organization, { id, login }: { id: number | bigint; login: string }) {
    const githubId = String(id);
    const [member] = db
        .select({ autoAdmitted: schema.user.autoAdmitted })
        .from(schema.account)
        .innerJoin(schema.user, eq(schema.user.id, schema.account.userId))
        .where(and(eq(schema.account.providerId, 'github'), eq(schema.account.accountId, githubId)))
        .all();
    if (member ? !member.autoAdmitted : !isClaimed(db) || invitedRole(db, githubId)) return;
    const verdict = await organization.membership(login);
    if (member) {
        if (verdict === 'member') return;
        if (verdict === 'not_member') removeMemberAccount(db, githubId);
        throw notInvited();
    }
    verdicts.getStore()!.set(githubId, verdict);
}

function removeMemberAccount(db: Database, githubId: string) {
    const [found] = db
        .select({ id: schema.account.userId })
        .from(schema.account)
        .where(and(eq(schema.account.providerId, 'github'), eq(schema.account.accountId, githubId)))
        .all();
    if (found) removeMember(db, found.id);
}

async function admit(db: Database, organization: Organization, { accountId, userId }: { accountId: string; userId: string }, claimToken: string) {
    const flow = await getOAuthState();
    const claimed = isClaimed(db);
    const invited = claimed ? invitedRole(db, accountId) : undefined;
    const current = organization.signIn();
    const admitted =
        claimed && !invited && current.available && current.enabled && verdicts.getStore()?.get(accountId) === 'member' ? current.role : undefined;
    const role = claimed ? (invited ?? admitted) : claimedRole(db, claimToken, flow?.serverContext?.claim);
    if (!role) throw notInvited();
    db.update(schema.user)
        .set({ role, autoAdmitted: admitted !== undefined })
        .where(eq(schema.user.id, userId))
        .run();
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

export function createAuth({ db, atomically, baseURL, secret, github, organization, signedIn }: Options) {
    const auth = betterAuth({
        baseURL,
        basePath: authPath,
        secret,
        database: database(db, atomically),
        socialProviders: github ? { github: githubProvider(github, (profile) => vet(db, organization, profile)) } : {},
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
                        await admit(db, organization, account, context?.getCookie(claimCookie) ?? '');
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
    const handler = auth.handler;
    return Object.assign(auth, { handler: (request: Request) => verdicts.run(new Map(), () => handler(request)) });
}
