import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState } from 'better-auth/api';
import type { GithubProfile } from 'better-auth/social-providers';
import { and, eq } from 'drizzle-orm';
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

type Admissions = Map<string, Role>;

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

async function vet(db: Database, organization: Organization, admissions: Admissions, { id, login }: { id: number | bigint; login: string }) {
    const githubId = String(id);
    admissions.delete(githubId);
    const [member] = db
        .select({ id: schema.user.id, autoAdmitted: schema.user.autoAdmitted })
        .from(schema.account)
        .innerJoin(schema.user, eq(schema.user.id, schema.account.userId))
        .where(and(eq(schema.account.providerId, 'github'), eq(schema.account.accountId, githubId)))
        .all();
    if (member?.autoAdmitted) {
        if ((await organization.membership(login)) === 'not_member' && !removeMember(db, member.id)) throw notInvited();
        return;
    }
    if (member || !isClaimed(db) || invitedRole(db, githubId)) return;
    const { available, enabled, role } = organization.signIn();
    if (available && enabled && (await organization.membership(login)) === 'member') admissions.set(githubId, role);
}

async function admit(db: Database, admissions: Admissions, { accountId, userId }: { accountId: string; userId: string }, claimToken: string) {
    const flow = await getOAuthState();
    const claimed = isClaimed(db);
    const invited = claimed ? invitedRole(db, accountId) : undefined;
    const admitted = claimed && !invited ? admissions.get(accountId) : undefined;
    const role = claimed ? (invited ?? admitted) : claimedRole(db, claimToken, flow?.serverContext?.claim);
    admissions.delete(accountId);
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
    const admissions: Admissions = new Map();
    return betterAuth({
        baseURL,
        basePath: authPath,
        secret,
        database: database(db, atomically),
        socialProviders: github ? { github: githubProvider(github, (profile) => vet(db, organization, admissions, profile)) } : {},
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
                        await admit(db, admissions, account, context?.getCookie(claimCookie) ?? '');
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
