import type { EmitterWebhookEvent } from '@octokit/webhooks';
import { parseCookies } from 'better-auth/cookies';
import { DurableObject } from 'cloudflare:workers';
import { and, eq, gt, isNull, sql as query } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import { sortBy } from 'es-toolkit';
import migrations from '../../drizzle/migrations';
import { parseLabel, retryableReasons, runnerVersion, type Profile, type StopReason } from '../lib/cloudflare';
import type { LinkPurpose, Subscriptions } from '../lib/email';
import { boardPage, queuedRows, type BoardQuery } from '../lib/activity';
import { jobStatuses } from '../lib/jobs';
import { appEvents, appInstallUrl, appPermissionsUrl, memberSignInPermission, withMemberSignIn, type AppAccess } from '../lib/github-app';
import { limitsSchema, releaseLimits, type Limits } from '../lib/limits';
import { historyRows, type HistoryQuery } from '../lib/search';
import { liveKeys, publishWindows, type AppLiveKey } from '../lib/live/keys';
import { sessionEnded, signedOutMessage } from '../lib/live/protocol';
import { authPath, claimCookie } from '../lib/session';
import type { SystemHealthData } from '../lib/system-health';
import { refusals, type Invite, type Member, type MemberSignIn, type Role, type Team, type TeamRefusal } from '../lib/team';
import { productUpdate, type ProductRelease } from '../lib/product';
import type { RunnerOutput } from '../lib/runner-log';
import { runnerDownload, type RunnerAttempt, type RunnerRelease } from '../lib/runner-version';
import { createAuth, type Database } from './auth';
import { claimId, digest, isLiveClaimId, startClaim } from './claim';
import { account, invite, rateLimit, session, user, verification } from './auth-schema';
import { noteCommit, pruneChecks, publishChecks } from './checks';
import { Mailer } from './email';
import { connectGitHub, convertManifest, disconnected, isAppDeleted, rateLimitDelay, type GitHubClient, type Membership } from './github';
import { createPublisher, type Recipient } from './live';
import {
    assigned,
    latestFork,
    readEstimates,
    readRunCommit,
    readRunnerOutput,
    readRunRecords,
    readSnapshot,
    readSpending,
    readWorkflows,
    searchRecords,
} from './queries';
import { attempts, claims, githubStates, setupCode } from './schema';
import { cancelInvite, changeRole, isAdminSession, isClaimed, readTeam, removeAutoAdmittedMember, removeMember, saveInvite } from './team';
import type { Env } from './env';

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeLifetimeMs = 24 * 60 * 60 * 1000;
const attemptWindowMs = 15 * 60 * 1000;
const attemptLimit = 5;
const deliveryRetentionMs = 7 * 24 * 60 * 60 * 1000;
const rateLimitRetentionMs = 24 * 60 * 60 * 1000;
const emailSendRetentionMs = 90 * 24 * 60 * 60 * 1000;
const tickMs = 5 * 60 * 1000;
const memberReviewMs = 24 * 60 * 60 * 1000;
const retryDelayMs = 30 * 1000;
const backoffCapMs = 5 * 60 * 1000;
const githubStateMs = 60 * 60 * 1000;
const releaseCheckMs = 24 * 60 * 60 * 1000;
const releaseRetryMs = 60 * 60 * 1000;
const registrationWindowMs = 5 * 60 * 1000;
const registrationsPerWindow = 1200;
const redeliveryHorizonMs = 3 * 24 * 60 * 60 * 1000;
const redeliveriesPerPass = 50;
const deliverySettleMs = 60 * 1000;
const activityKeys = [liveKeys.snapshot, liveKeys.search, liveKeys.board, liveKeys.history];
const limitKeys = [liveKeys.limits, liveKeys.snapshot, liveKeys.board, liveKeys.history];
const appKeys = [liveKeys.snapshot, liveKeys.appAccess, liveKeys.appDeleted];
const appAdminKeys = [liveKeys.registeredApp, liveKeys.demoRepositories];
const redeliveredEvents: string[] = [...appEvents.map(({ event }) => event), 'installation', 'installation_repositories'];
const pullRequestEvents = ['pull_request', 'pull_request_target', 'pull_request_review', 'pull_request_review_comment'];
const advanceJob = `DO UPDATE SET status = excluded.status, conclusion = excluded.conclusion, started_at = excluded.started_at,
    completed_at = excluded.completed_at, runner_id = COALESCE(excluded.runner_id, jobs.runner_id), queued_since = COALESCE(excluded.queued_since, jobs.queued_since)
WHERE instr('${jobStatuses.join(' ')}', excluded.status) > instr('${jobStatuses.join(' ')}', jobs.status)`;
const pendingCleanup = 'stopped_at IS NOT NULL AND cleanup IS NULL AND runner_id IS NOT NULL';
const claimedOutcome = (down: 'exited_at' | 'stopped_at') => `CASE
    WHEN launches.${down} >= launches.stop_by THEN 'lifetime_limit'
    WHEN EXISTS (
        SELECT 1 FROM jobs WHERE jobs.repo_id = launches.repo_id AND jobs.runner_id = launches.runner_id AND jobs.completed_at <= launches.${down}
    ) THEN 'completed'
    ELSE 'lost'
END`;
type StoredApp = {
    app_id: number;
    slug: string;
    owner: string;
    personal: number;
    client_id: string;
    client_secret: string;
    private_key: string;
    webhook_secret: string;
    installation_id: number | null;
};

type StatePurpose = 'register' | 'install';

export type AppCreator = { stateOwner: string; claim: { github: boolean } | null } | 'forbidden' | null;

export type Uninstalled = { app: { owner: string; slug: string; personal: boolean } | null };

type JobPayload = EmitterWebhookEvent<'workflow_job'>['payload']['workflow_job'];

type RunPayload = EmitterWebhookEvent<'workflow_run'>['payload']['workflow_run'];

export type Repository = Pick<EmitterWebhookEvent<'workflow_job'>['payload']['repository'], 'id' | 'full_name'>;

type Admitted = { name: string; label: string; repository: string; instance: Profile; lifetimeMs: number };

type LiveLaunch = { name: string; runner_id: number | null };

type StoredReason = StopReason | 'abandoned';

type FailedDelivery = { id: number; at: number; tried: number };

type DeliveryProgress = { since: number; resume?: { cursor: string; newest: number }; failed: Record<string, FailedDelivery> };

type StoppingLaunch = {
    runner_id: number | null;
    claimed_at: number | null;
    stop_reason: StoredReason | null;
    cleanup: string | null;
    stop_by: number;
};

type ClosedLaunch = {
    repo_id: number;
    label: string;
    runner_id: number | null;
    launched_at: number;
    claimed_at: number | null;
    stop_reason: StoredReason;
    cleanup: string | null;
};

export type WorkflowJob = Pick<
    JobPayload,
    | 'id'
    | 'run_id'
    | 'run_attempt'
    | 'workflow_name'
    | 'head_branch'
    | 'head_sha'
    | 'name'
    | 'labels'
    | 'html_url'
    | 'status'
    | 'conclusion'
    | 'created_at'
    | 'completed_at'
    | 'runner_id'
    | 'runner_name'
    | 'steps'
> & { started_at: string | null };

export type WorkflowRun = Pick<RunPayload, 'id' | 'run_attempt' | 'head_branch' | 'head_sha' | 'event' | 'actor' | 'path' | 'pull_requests'> & {
    head_repository: { id: number } | null;
    display_title?: string;
    status?: string;
};

export type QueuedJobs = { repository: Repository; runs: WorkflowRun[]; jobs: WorkflowJob[] };

export const installation = (env: Env) => env.CONTROLLER.getByName('installation');

export const hasRunnerLabel = ({ labels, run_id }: { labels: string[]; run_id: number }) =>
    labels.length === 1 && parseLabel(labels[0])?.runId === String(run_id);

async function settle(work: Promise<unknown>[]) {
    const failures = (await Promise.allSettled(work)).filter((result) => result.status === 'rejected');
    for (const { reason } of failures) console.error(reason);
    return failures;
}

async function settleOrThrow(work: Promise<unknown>[]) {
    const [failure] = await settle(work);
    if (failure) throw failure.reason;
}

function createSetupCode() {
    const characters = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => codeAlphabet[byte % codeAlphabet.length]).join('');
    return characters.match(/.{4}/g)!.join('-');
}

export class Coordinator extends DurableObject<Env> {
    protected issuedUntil = 0;
    protected github: GitHubClient = disconnected;
    protected launching = new Map<string, Promise<void>>();
    protected passing?: Promise<void>;
    protected publishing?: Promise<void>;
    protected checkingReleases?: Promise<void>;
    protected mailing?: Promise<void>;
    protected unpublished = false;
    protected draining?: Promise<Uninstalled>;
    protected publishLive = createPublisher<AppLiveKey>({ recipients: () => this.liveSockets(), windows: publishWindows });
    protected callTimeoutMs = 30 * 1000;
    protected db: Database;
    protected authCache?: { origin: string; auth: ReturnType<typeof createAuth> };

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.db = drizzle(ctx.storage);
        this.migrateStorage();
        this.github = this.storedClient();
        if (!ctx.storage.kv.get('checks_since')) ctx.storage.kv.put('checks_since', Date.now());
        if (env.RESET_OWNER === 'true') this.resetOwner(env.CF_VERSION_METADATA.id);
    }

    protected migrateStorage() {
        migrate(this.db, migrations);
        const legacyInstalled = this.ctx.storage.kv.get<string[]>('installed_repositories');
        if (legacyInstalled) {
            this.ctx.storage.sql.exec(
                'UPDATE repositories SET installed = 1 WHERE full_name IN (SELECT value FROM json_each(?))',
                JSON.stringify(legacyInstalled)
            );
            this.ctx.storage.kv.delete('installed_repositories');
        }
    }

    async fetch(request: Request) {
        const { pathname, origin } = new URL(request.url);
        const auth = this.authFor(origin);
        if (pathname.startsWith(`${authPath}/`)) {
            const response = await auth.handler(request);
            if (request.method !== 'GET') this.liveSockets();
            return response;
        }
        const found = await auth.api.getSession({ headers: request.headers });
        if (!found) return new Response(null, { status: 401 });
        const [client, server] = Object.values(new WebSocketPair());
        this.ctx.acceptWebSocket(server, [found.session.id]);
        return new Response(null, { status: 101, webSocket: client });
    }

    async member(cookie: string, origin: string): Promise<Member | null> {
        const found = await this.authFor(origin).api.getSession({ headers: new Headers({ cookie }) });
        if (!found) return null;
        const { id, name, image, role, timezone } = found.user;
        return { id, name, image: image ?? null, role: role as Role, timezone: timezone ?? null, sessionId: found.session.id };
    }

    async saveTimezone(userId: string, timezone: string, detected: boolean) {
        const saved = this.db
            .update(user)
            .set({ timezone })
            .where(and(eq(user.id, userId), detected ? isNull(user.timezone) : undefined))
            .returning({ id: user.id })
            .all();
        if (!saved.length) return;
        this.publishLive([liveKeys.session], { users: [userId] });
    }

    async claimant(cookie: string) {
        const id = claimId(this.db, parseCookies(cookie).get(claimCookie) ?? '');
        if (!id || isClaimed(this.db)) return null;
        return { id, github: this.app() !== undefined && !(await this.appDeleted()) };
    }

    async appCreator(cookie: string, origin: string): Promise<AppCreator> {
        const member = await this.member(cookie, origin);
        if (member) return member.role === 'admin' ? { stateOwner: member.sessionId, claim: null } : 'forbidden';
        const claim = await this.claimant(cookie);
        return claim && { stateOwner: claim.id, claim: { github: claim.github } };
    }

    async redeemSetupCode(code: string, client: string): Promise<{ token: string; expiresAt: number } | { error: 'refused' | 'limited' }> {
        const key = `claim:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const claim = this.ctx.storage.transactionSync(() => (isClaimed(this.db) ? null : startClaim(this.db, code)));
        if (!claim) return { error: 'refused' };
        this.ctx.storage.sql.exec('DELETE FROM attempts WHERE key = ?', key);
        return claim;
    }

    async team(): Promise<Team> {
        return { ...readTeam(this.db), signIn: this.memberSignIn() };
    }

    protected memberSignIn(): MemberSignIn {
        const app = this.app();
        const stored = this.ctx.storage.kv.get<Pick<MemberSignIn, 'enabled' | 'role'>>('member_sign_in') ?? { enabled: false, role: 'viewer' };
        return { available: app !== undefined && app.personal !== 1, organization: app?.owner ?? '', ...stored };
    }

    async saveMemberSignIn(sessionId: string, enabled: boolean, role: Role): Promise<TeamRefusal | null> {
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        if (!this.memberSignIn().available) return 'not_organization';
        if (enabled) {
            const members = (await this.appAccess())?.checks.find(({ key }) => key === memberSignInPermission);
            if (members?.state !== 'ok') return 'permission_missing';
        }
        this.ctx.storage.kv.put('member_sign_in', { enabled, role });
        this.publishLive([liveKeys.team], 'admins');
        this.publishLive([liveKeys.appAccess], 'everyone');
        return null;
    }

    protected async organizationMembership(login: string): Promise<Membership> {
        const app = this.app();
        if (!app || app.personal === 1) return 'unknown';
        return this.within(this.github.organizationMembership(app.owner, login)).catch((error) => {
            console.error(`Membership of ${login} in ${app.owner} could not be checked`, error);
            return 'unknown';
        });
    }

    async reviewMembers(now = Date.now()): Promise<number> {
        const { kv } = this.ctx.storage;
        if (now - (kv.get<number>('members_reviewed_at') ?? 0) < memberReviewMs) return 0;
        kv.put('members_reviewed_at', now);
        const admitted = this.db
            .select({ id: user.id, name: user.name, accountId: account.accountId })
            .from(user)
            .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, 'github')))
            .where(eq(user.autoAdmitted, true))
            .all();
        let revoked = 0;
        for (const { id, name, accountId } of admitted) {
            const login = await this.within(this.github.githubLogin(accountId)).catch((error) => {
                console.error(`The GitHub login of account ${accountId} could not be read`, error);
                return undefined;
            });
            if (login === undefined) continue;
            if (login !== null && login !== name) this.db.update(user).set({ name: login }).where(eq(user.id, id)).run();
            const verdict = login === null ? 'not_member' : await this.organizationMembership(login);
            if (verdict !== 'not_member') continue;
            if (removeAutoAdmittedMember(this.db, id)) revoked++;
        }
        if (revoked) {
            this.liveSockets();
            this.publishLive([liveKeys.team, liveKeys.emailFailures], 'admins');
        }
        return revoked;
    }

    async invite(sessionId: string, login: string, role: Role): Promise<TeamRefusal | null> {
        const found = await this.within(this.github.findUser(login));
        if (this.ctx.storage.kv.get('uninstalling')) return 'uninstalling';
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        const refusal = found ? saveInvite(this.db, { ...found, role } satisfies Invite) : 'unknown_user';
        if (!refusal) this.publishLive([liveKeys.team], 'admins');
        return refusal;
    }

    async cancelInvite(sessionId: string, githubId: string): Promise<TeamRefusal | null> {
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        cancelInvite(this.db, githubId);
        this.publishLive([liveKeys.team], 'admins');
        return null;
    }

    async changeRole(sessionId: string, userId: string, role: Role): Promise<TeamRefusal | null> {
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        const refusal = changeRole(this.db, userId, role);
        if (refusal) return refusal;
        this.publishLive([liveKeys.team], 'admins');
        this.publishLive([liveKeys.session], { users: [userId] });
        return null;
    }

    async removeMember(sessionId: string, userId: string): Promise<TeamRefusal | null> {
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        const refusal = removeMember(this.db, userId);
        this.liveSockets();
        if (!refusal) this.publishLive([liveKeys.team, liveKeys.emailFailures], 'admins');
        return refusal;
    }

    async saveLimits(sessionId: string, limits: Limits): Promise<TeamRefusal | null> {
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        await this.saveSettings(limits);
        return null;
    }

    async uninstallAs(sessionId: string): Promise<Uninstalled | null> {
        return isAdminSession(this.db, sessionId) ? this.uninstall() : null;
    }

    async emailSettings(userId: string) {
        return this.mailer().view(userId);
    }

    async saveReportAddress(userId: string, address: string, origin: string) {
        if (!this.attempt(`email:${userId}`)) return 'Too many attempts. Try again in 15 minutes.';
        const refusal = await this.mailer().saveAddress(userId, address, origin);
        this.publishLive([liveKeys.emailSettings], { users: [userId] });
        return refusal;
    }

    async resendReportConfirmation(userId: string, origin: string) {
        if (!this.attempt(`email:${userId}`)) return 'Too many attempts. Try again in 15 minutes.';
        return this.mailer().sendConfirmation(userId, origin);
    }

    async saveReportSubscriptions(userId: string, subscriptions: Subscriptions) {
        this.mailer().subscribe(userId, subscriptions);
        this.publishLive([liveKeys.emailSettings], { users: [userId] });
    }

    async saveEmailSender(sessionId: string, domain: string, timeZone: string): Promise<TeamRefusal | null> {
        if (!isAdminSession(this.db, sessionId)) return 'not_admin';
        this.mailer().saveSender(domain, timeZone);
        this.publishLive([liveKeys.emailSettings], 'everyone');
        return null;
    }

    async sendTestEmail(sessionId: string, userId: string, origin: string) {
        if (!isAdminSession(this.db, sessionId)) return refusals.not_admin;
        const refusal = await this.mailer().sendTest(userId, origin);
        if (!refusal) {
            this.publishLive([liveKeys.emailSettings], 'everyone');
            await this.arm();
        }
        return refusal;
    }

    async emailLink(purpose: LinkPurpose, token: string) {
        return this.mailer().readLink(purpose, token);
    }

    async confirmEmail(token: string) {
        const found = await this.mailer().confirm(token);
        if (!found) return null;
        this.publishLive([liveKeys.emailSettings], { users: [found.userId] });
        return { address: found.address };
    }

    async unsubscribeEmail(token: string) {
        const userId = await this.mailer().unsubscribe(token);
        if (userId) this.publishLive([liveKeys.emailSettings], { users: [userId] });
        return userId !== null;
    }

    async emailFailures() {
        return this.mailer().failures();
    }

    async webhookApp() {
        const app = this.app();
        return app && { secret: app.webhook_secret, installationId: app.installation_id };
    }

    async createState(sessionId: string, purpose: StatePurpose) {
        if (!this.maySetUpApp(sessionId)) return null;
        const state = crypto.getRandomValues(new Uint8Array(32)).toHex();
        const now = Date.now();
        this.ctx.storage.sql.exec('DELETE FROM github_states WHERE expires_at <= ?', now);
        this.ctx.storage.sql.exec(
            'INSERT INTO github_states (hash, session_id, purpose, expires_at) VALUES (?, ?, ?, ?)',
            digest(state),
            sessionId,
            purpose,
            now + githubStateMs
        );
        return state;
    }

    async installationUrl(sessionId: string) {
        const state = await this.createState(sessionId, 'install');
        return state && appInstallUrl(this.app()!.slug, state);
    }

    async appDeleted() {
        const app = this.app();
        return app !== undefined && (await this.within(isAppDeleted({ appId: app.app_id, privateKey: app.private_key })));
    }

    async appAccess(): Promise<AppAccess | null> {
        const app = this.app();
        if (!app?.installation_id) return null;
        const access = await this.within(this.storedClient().access());
        const checks = withMemberSignIn(access.checks, app.personal !== 1, this.memberSignIn().enabled);
        return { ...access, checks, permissionsUrl: appPermissionsUrl({ ...app, personal: app.personal === 1 }) };
    }

    async registerApp(sessionId: string, code: string, state: string) {
        if (!this.consumeState(sessionId, state, 'register')) return null;
        const previous = this.app();
        const replaceable = await this.appDeleted();
        const app = await this.within(convertManifest(code));
        if (!this.maySetUpApp(sessionId)) return null;
        if (replaceable) this.ctx.storage.sql.exec('DELETE FROM app WHERE app_id = ?', previous!.app_id);
        const stored = this.ctx.storage.sql
            .exec(
                `INSERT INTO app (id, app_id, slug, owner, personal, client_id, client_secret, private_key, webhook_secret) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT DO NOTHING RETURNING id`,
                app.appId,
                app.slug,
                app.owner,
                Number(app.personal),
                app.clientId,
                app.clientSecret,
                app.privateKey,
                app.webhookSecret
            )
            .toArray();
        if (!stored.length) return { slug: app.slug, stored: false };
        this.ctx.storage.sql.exec('UPDATE repositories SET installed = 0 WHERE installed = 1');
        this.github = disconnected;
        this.authCache = undefined;
        this.publishApp();
        return { slug: app.slug, stored: true };
    }

    async installApp(sessionId: string, installationId: number, state: string) {
        const app = this.app();
        if (app?.installation_id === installationId) return true;
        if (!app || !this.consumeState(sessionId, state, 'install')) return false;
        return this.adoptInstallation(app, installationId, app.installation_id, () => this.maySetUpApp(sessionId));
    }

    async refreshInstallation(installationId: number) {
        const app = this.app();
        if (app?.installation_id === installationId) await this.adoptInstallation(app, installationId, installationId);
    }

    async refreshAccess(installationId: number) {
        if (this.app()?.installation_id !== installationId) return;
        this.publishLive([liveKeys.appAccess], 'everyone');
        this.publishLive([liveKeys.demoRepositories], 'admins');
    }

    async disconnectInstallation(installationId: number) {
        const removed = this.ctx.storage.sql
            .exec('UPDATE app SET installation_id = NULL WHERE installation_id = ? RETURNING id', installationId)
            .toArray();
        if (!removed.length) return;
        this.ctx.storage.sql.exec('UPDATE repositories SET installed = 0 WHERE installed = 1');
        this.github = disconnected;
        this.publishApp();
    }

    async recordJob(delivery: string, repository: Repository, job: WorkflowJob, origin?: string) {
        if (origin) this.ctx.storage.kv.put('origin', origin);
        this.signalRun(repository.id, job.run_id);
        const ours = hasRunnerLabel(job);
        const taken = job.status === 'in_progress' || job.status === 'completed';
        if (!ours && !(taken && this.liveLabel(repository.id, job.runner_name))) return;
        let mismatched: string[] = [];
        const recorded = this.once(delivery, () => {
            if (taken) mismatched = this.stopMismatched(repository.id, job);
            if (!ours) return;
            this.upsertRepository(repository);
            this.applyJob(repository.id, job);
            const headSha = readRunCommit(this.ctx.storage.sql, repository.id, job.run_id);
            if (headSha) noteCommit(this.ctx.storage, repository.id, headSha);
        });
        if (recorded) {
            this.changed();
            this.publishRecords(repository.id, job.run_id);
        }
        await this.closeAll(mismatched);
        await this.reconcile();
    }

    async recordRun(delivery: string, repository: Repository, run: WorkflowRun, origin?: string) {
        if (origin) this.ctx.storage.kv.put('origin', origin);
        let blocked: string[] = [];
        const recorded = this.once(delivery, () => {
            this.upsertRepository(repository);
            this.upsertRun(repository.id, run);
            blocked = this.stopBlockedRun(repository.id, run.id);
            const completed = run.status === 'completed' ? { runId: run.id, attempt: run.run_attempt } : undefined;
            noteCommit(this.ctx.storage, repository.id, run.head_sha, completed);
        });
        if (recorded) {
            this.changed();
            this.publishRecords(repository.id, run.id);
        }
        this.signalRun(repository.id, run.id);
        await this.closeAll(blocked);
        await this.reconcile();
    }

    async settings(): Promise<Limits> {
        return this.currentSettings();
    }

    async snapshot(days: number, timeZone = 'UTC') {
        const app = this.app();
        return readSnapshot(this.ctx.storage.sql, days, {
            timeZone,
            limits: this.currentSettings(),
            app: app && { slug: app.slug, owner: app.owner },
            limitsConfirmed: this.ctx.storage.kv.get('settings') !== undefined,
            releases: this.ctx.storage.kv.get<RunnerRelease[]>('runner_releases') ?? [],
            productRelease: this.ctx.storage.kv.get<ProductRelease | null>('product_release') ?? null,
            attempt: this.ctx.storage.kv.get<RunnerAttempt>('runner_attempt'),
        });
    }

    async runRecords(repoId: number, runId: number) {
        return readRunRecords(this.ctx.storage.sql, repoId, runId);
    }

    async systemHealth(): Promise<SystemHealthData> {
        const { kv } = this.ctx.storage;
        return {
            failedDeliveries: Object.keys(kv.get<DeliveryProgress>('deliveries')?.failed ?? {}).length,
            lastEmailSentAt: this.mailer().lastSentAt(),
        };
    }

    async repositorySource(repoId: number) {
        const credentials = await this.installationCredentials();
        const [repository] = this.ctx.storage.sql
            .exec<{ full_name: string }>('SELECT full_name FROM repositories WHERE repo_id = ?', repoId)
            .toArray();
        if (!credentials || !repository) return null;
        return { repository: repository.full_name, credentials };
    }

    async installationCredentials() {
        const app = this.app();
        if (!app?.installation_id) return null;
        return { appId: app.app_id, privateKey: app.private_key, installationId: app.installation_id };
    }

    async runSource(repoId: number, runId: number) {
        const source = await this.repositorySource(repoId);
        if (!source) return null;
        const [pull] = this.ctx.storage.sql
            .exec<{ number: number; title: string | null }>(
                'SELECT pr_number AS number, title FROM runs WHERE repo_id = ? AND run_id = ? AND pr_number IS NOT NULL ORDER BY attempt DESC LIMIT 1',
                repoId,
                runId
            )
            .toArray();
        return {
            ...source,
            pullRequest: pull && { number: pull.number, title: pull.title ?? '' },
            starting: [...(await this.startingJobs())],
            estimates: readEstimates(this.ctx.storage.sql, 'jobs.repo_id = ? AND jobs.run_id = ?', repoId, runId),
        };
    }

    async workflows(repoId: number, runId: number) {
        return readWorkflows(this.ctx.storage.sql, repoId, runId, await this.startingJobs());
    }

    protected async startingJobs() {
        const queued = queuedRows(await this.snapshot(1));
        return new Set(queued.flatMap(({ job, state }) => (state === 'starting' ? [job.id] : [])));
    }

    async board(query: BoardQuery) {
        return boardPage(await this.snapshot(1), new Date().toISOString(), query);
    }

    async history(query: HistoryQuery, timeZone: string) {
        return historyRows(await this.snapshot(query.days, timeZone), query);
    }

    async search(query: string) {
        return searchRecords(this.ctx.storage.sql, query);
    }

    async saveSettings(limits: Limits) {
        const settings = limitsSchema.parse(limits);
        this.ctx.storage.transactionSync(() => {
            this.ctx.storage.kv.put('settings', settings);
            this.ctx.storage.sql.exec('UPDATE labels SET failures = 0, next_launch_at = NULL');
        });
        this.publishLive(limitKeys, 'everyone');
        await this.reconcile();
    }

    async saveRunnerLog(name: string, log: string, final = false) {
        const [updated] = this.ctx.storage.sql
            .exec<{ stopped_at: number | null }>(
                `UPDATE launches SET log = ?
                WHERE name = ? AND (stopped_at IS NULL OR (? AND stop_reason IS NOT 'completed'))
                RETURNING stopped_at`,
                log,
                name,
                Number(final)
            )
            .toArray();
        if (updated && updated.stopped_at !== null) this.publishLive([liveKeys.runnerOutput], 'everyone');
    }

    async recordDownload(name: string, version: string, downloaded: boolean) {
        const [launch] = this.ctx.storage.sql
            .exec<{ launchedAt: number; row: number }>('SELECT launched_at AS launchedAt, rowid AS row FROM launches WHERE name = ?', name)
            .toArray();
        const latest = this.ctx.storage.kv.get<RunnerAttempt>('runner_attempt');
        if (!launch || (latest && (latest.launchedAt - launch.launchedAt || latest.row - launch.row) > 0)) return;
        this.ctx.storage.kv.put('runner_attempt', { version, downloaded, ...launch } satisfies RunnerAttempt);
        this.publishLive([liveKeys.snapshot], 'everyone');
    }

    async runnerOutput(name: string): Promise<RunnerOutput> {
        return readRunnerOutput(this.ctx.storage.sql, name);
    }

    async exited(name: string, detail?: string) {
        const known = this.ctx.storage.sql.exec(
            'UPDATE launches SET exit_detail = COALESCE(exit_detail, ?) WHERE name = ? RETURNING name',
            detail ?? null,
            name
        );
        if (!known.toArray().length) return;
        this.publishLive([liveKeys.runnerOutput], 'everyone');
        this.recordExit(name);
        await this.arm();
    }

    async registeredApp(): Promise<Uninstalled> {
        const app = this.app();
        return { app: app ? { owner: app.owner, slug: app.slug, personal: app.personal === 1 } : null };
    }

    async uninstall() {
        this.draining ??= this.drain().finally(() => {
            this.draining = undefined;
        });
        return this.draining.catch(async (error) => {
            await this.arm();
            throw error;
        });
    }

    alarm() {
        if (this.draining) return Promise.resolve();
        this.passing ??= this.pass().finally(() => {
            this.passing = undefined;
        });
        return this.passing;
    }

    async issueSetupCode() {
        const claimed = isClaimed(this.db);
        const now = Date.now();
        if (claimed || this.issuedUntil > now) return { claimed, code: null };
        this.issuedUntil = now + codeLifetimeMs;
        return { claimed, code: this.storeSetupCode() };
    }

    async requestSetupCode(client: string): Promise<{ code: string } | { error: 'refused' | 'limited' }> {
        if (isClaimed(this.db)) return { error: 'refused' };
        if (!this.attempt(`code:${client}`)) return { error: 'limited' };
        return { code: this.storeSetupCode() };
    }

    protected mailer() {
        return new Mailer({
            storage: this.ctx.storage,
            db: this.db,
            binding: this.env.EMAIL,
            secret: () => this.authSecret(),
            within: (call) => this.within(call),
            upgrade: () => this.availableUpgrade(),
            recorded: () => this.publishLive([liveKeys.emailFailures, liveKeys.systemHealth], 'admins'),
        });
    }

    protected sendReports(now = Date.now()) {
        this.mailing ??= this.mailer()
            .deliver(now)
            .catch((error) => console.error('Reports were not sent', error))
            .finally(() => {
                this.mailing = undefined;
            });
        return this.mailing;
    }

    protected app() {
        return this.ctx.storage.sql
            .exec<StoredApp>('SELECT app_id, slug, owner, personal, client_id, client_secret, private_key, webhook_secret, installation_id FROM app')
            .toArray()[0];
    }

    protected maySetUpApp(stateOwner: string) {
        if (this.ctx.storage.kv.get('uninstalling')) return false;
        return isAdminSession(this.db, stateOwner) || (!isClaimed(this.db) && isLiveClaimId(this.db, stateOwner));
    }

    protected consumeState(sessionId: string, state: string, purpose: StatePurpose) {
        const consumed = this.ctx.storage.sql.exec(
            'DELETE FROM github_states WHERE hash = ? AND session_id = ? AND purpose = ? AND expires_at > ? RETURNING hash',
            digest(state),
            sessionId,
            purpose,
            Date.now()
        );
        return consumed.toArray().length > 0;
    }

    protected async adoptInstallation({ app_id, private_key }: StoredApp, installationId: number, expected: number | null, permitted = () => true) {
        const client = connectGitHub({ appId: app_id, privateKey: private_key, installationId });
        const repositories = await this.within(client.repositories());
        if (!permitted()) return false;
        const adopted = this.ctx.storage.sql
            .exec('UPDATE app SET installation_id = ? WHERE app_id = ? AND installation_id IS ? RETURNING id', installationId, app_id, expected)
            .toArray();
        if (!adopted.length) return false;
        this.ctx.storage.transactionSync(() => {
            this.ctx.storage.sql.exec('UPDATE repositories SET installed = 0 WHERE installed = 1');
            for (const repository of repositories) this.upsertRepository(repository, true);
        });
        this.github = client;
        this.ctx.storage.kv.put('tick_at', Date.now());
        this.publishApp();
        this.changed();
        await this.reconcile();
        return true;
    }

    protected authFor(origin: string) {
        if (this.authCache?.origin !== origin) {
            const app = this.app();
            const auth = createAuth({
                db: this.db,
                atomically: (work) => this.ctx.storage.transaction(work),
                baseURL: origin,
                secret: this.authSecret(),
                github: app && { clientId: app.client_id, clientSecret: app.client_secret },
                organization: { signIn: () => this.memberSignIn(), membership: (login) => this.organizationMembership(login) },
                signedIn: (userId) => {
                    this.publishLive([liveKeys.team, liveKeys.emailFailures], 'admins');
                    this.publishLive([liveKeys.session], { users: [userId] });
                },
            });
            this.authCache = { origin, auth };
        }
        return this.authCache.auth;
    }

    protected authSecret() {
        const stored = this.ctx.storage.kv.get<string>('auth_secret');
        if (stored) return stored;
        const created = crypto.getRandomValues(new Uint8Array(32)).toHex();
        this.ctx.storage.kv.put('auth_secret', created);
        return created;
    }

    protected storedClient(): GitHubClient {
        const app = this.app();
        if (!app?.installation_id) return disconnected;
        return connectGitHub({ appId: app.app_id, privateKey: app.private_key, installationId: app.installation_id });
    }

    protected signalQueuedRuns(labels: string[]) {
        const runs = this.ctx.storage.sql
            .exec<{ repo_id: number; run_id: number }>(
                "SELECT DISTINCT repo_id, run_id FROM jobs WHERE status = 'queued' AND label IN (SELECT value FROM json_each(?))",
                JSON.stringify(labels)
            )
            .toArray();
        for (const { repo_id, run_id } of runs) this.signalRun(repo_id, run_id);
    }

    protected changed() {
        this.publishLive(activityKeys, 'everyone');
    }

    protected publishApp() {
        this.publishLive(appKeys, 'everyone');
        this.publishLive(appAdminKeys, 'admins');
    }

    protected publishRecords(repoId: number, runId: number) {
        this.publishLive([liveKeys.runRecordsFor(repoId, runId)], 'everyone');
    }

    protected publishClaimedRecords(name: string) {
        const claimed = this.ctx.storage.sql
            .exec<{ repo_id: number; run_id: number }>(
                `SELECT DISTINCT jobs.repo_id, jobs.run_id FROM launches
                JOIN jobs ON ${assigned}
                WHERE launches.name = ?`,
                name
            )
            .toArray();
        for (const { repo_id, run_id } of claimed) this.publishRecords(repo_id, run_id);
    }

    protected signalRun(repoId: number, runId: number) {
        this.publishLive([liveKeys.runSignal(repoId, runId)], 'everyone');
    }

    protected liveSockets(): Recipient[] {
        const sockets = this.openSockets(this.ctx.getWebSockets()).map((socket) => ({ socket, tag: this.ctx.getTags(socket)[0] }));
        const tags = JSON.stringify(sockets.map(({ tag }) => tag));
        const signedIn = new Map(
            this.db
                .select({ id: session.id, userId: user.id, role: user.role })
                .from(session)
                .innerJoin(user, eq(user.id, session.userId))
                .where(and(gt(session.expiresAt, new Date()), query`${session.id} IN (SELECT value FROM json_each(${tags}))`))
                .all()
                .map(({ id, ...member }) => [id, member])
        );
        this.closeSockets(sockets.filter(({ tag }) => !signedIn.has(tag)).map(({ socket }) => socket));
        return sockets.flatMap(({ socket, tag }) => {
            const member = signedIn.get(tag);
            return member ? [{ ...member, send: (data: string) => socket.send(data) }] : [];
        });
    }

    protected openSockets(sockets: WebSocket[]) {
        return sockets.filter((socket) => socket.readyState === WebSocket.OPEN);
    }

    protected closeSockets(sockets: WebSocket[]) {
        for (const socket of this.openSockets(sockets)) {
            socket.send(signedOutMessage);
            socket.close(sessionEnded, 'Signed out');
        }
    }

    protected async drain(): Promise<Uninstalled> {
        const { kv, sql } = this.ctx.storage;
        kv.put('uninstalling', true);
        await Promise.allSettled([this.passing, this.publishing, this.checkingReleases, this.mailing, ...this.launching.values()]);
        const live = sql.exec<{ name: string; stop_by: number }>('SELECT name, stop_by FROM launches WHERE stopped_at IS NULL').toArray();
        await settleOrThrow(live.map(({ name, stop_by }) => this.within(this.env.RUNNERS.getByName(name).stop(stop_by))));
        if (this.app()?.installation_id) {
            const registered = sql.exec<{ name: string }>('SELECT name FROM launches WHERE runner_id IS NOT NULL AND cleanup IS NULL').toArray();
            await settleOrThrow(registered.map(({ name }) => this.deregister(name)));
            await this.within(this.github.uninstall());
        }
        const uninstalled = await this.registeredApp();
        this.closeSockets(this.ctx.getWebSockets());
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.migrateStorage();
        this.github = disconnected;
        this.authCache = undefined;
        this.issuedUntil = 0;
        return uninstalled;
    }

    protected async pass() {
        const { kv } = this.ctx.storage;
        const now = Date.now();
        const tickDue = kv.get<number>('tick_at')! <= now;
        if (tickDue) kv.put('tick_at', now + tickMs);
        kv.put('recovery_at', now + retryDelayMs);
        const decisions = this.persistDecisions();
        await this.arm();
        await this.maintain(decisions);
        pruneChecks(this.ctx.storage);
        this.ctx.storage.sql.exec(
            "UPDATE launches SET log = NULL, exit_detail = NULL WHERE stop_reason = 'completed' AND (log IS NOT NULL OR exit_detail IS NOT NULL)"
        );
        if (tickDue) this.pruneExpired(now);
        if (tickDue) this.checkReleases();
        if (tickDue) await this.redeliverMissed().catch((error) => console.error('Missed webhooks were not redelivered', error));
        if (tickDue)
            await this.backfillQueued(() => this.within(this.github.queuedJobs())).catch((error) => console.error('Backfill skipped', error));
        await this.reconcile();
        kv.delete('recovery_at');
        await this.arm();
        if (tickDue) this.sendReports();
        if (tickDue) await this.reviewMembers().catch((error) => console.error('Members were not reviewed', error));
    }

    protected async redeliverMissed() {
        const { kv } = this.ctx.storage;
        const now = Date.now();
        const horizon = now - redeliveryHorizonMs;
        const { since, resume, failed } = kv.get<DeliveryProgress>('deliveries') ?? { since: 0, resume: undefined, failed: {} };
        const waiting = Object.keys(failed).length;
        const from = Math.max(since, horizon);
        const { deliveries, next } = await this.within(this.github.webhookDeliveries(from, resume?.cursor));
        const succeeded = new Set(deliveries.filter(({ status_code }) => status_code >= 200 && status_code < 300).map(({ guid }) => guid));
        for (const guid of succeeded) delete failed[guid];
        for (const { id, guid, event, delivered_at } of deliveries.toReversed()) {
            const at = Date.parse(delivered_at);
            if (!succeeded.has(guid) && redeliveredEvents.includes(event) && at >= from) failed[guid] ??= { id, at, tried: 0 };
        }
        for (const [guid, { at }] of Object.entries(failed)) if (at < horizon) delete failed[guid];
        const newest = resume?.newest ?? Math.max(from, ...deliveries.map(({ delivered_at }) => Date.parse(delivered_at)));
        const progress: DeliveryProgress = next
            ? { since, resume: { cursor: next, newest }, failed }
            : { since: Math.min(newest, now - deliverySettleMs), failed };
        const due = sortBy(Object.values(failed), ['tried', 'at']).slice(0, redeliveriesPerPass);
        for (const delivery of due) {
            delivery.tried = now;
            await this.within(this.github.redeliver(delivery.id)).catch((error) =>
                console.error(`Delivery ${delivery.id} was not redelivered`, error)
            );
        }
        kv.put('deliveries', progress);
        if (Object.keys(failed).length !== waiting) this.publishLive([liveKeys.systemHealth], 'admins');
    }

    protected checkReleases() {
        this.checkingReleases ??= Promise.all([
            this.checkDaily('releases_next_check', 'runner_releases', () => this.github.runnerReleases()),
            this.checkDaily('product_next_check', 'product_release', () => this.github.productRelease()),
        ])
            .then(() => {})
            .finally(() => {
                this.checkingReleases = undefined;
            });
    }

    protected async availableUpgrade(): Promise<ProductRelease | null> {
        const update = productUpdate(this.ctx.storage.kv.get<ProductRelease | null>('product_release') ?? null, undefined);
        return update && { version: update.latest, url: update.url };
    }

    protected async checkDaily<T>(due: string, key: string, read: () => Promise<T>) {
        const { kv } = this.ctx.storage;
        if (Date.now() < (kv.get<number>(due) ?? 0)) return;
        await this.within(read()).then(
            (found) => {
                if (found !== null) kv.put(key, found);
                kv.put(due, Date.now() + releaseCheckMs);
                this.publishLive([liveKeys.snapshot], 'everyone');
            },
            (error) => {
                kv.put(due, Date.now() + releaseRetryMs);
                console.error(`${key} was not checked`, error);
            }
        );
    }

    protected async backfillQueued(listQueued: () => Promise<QueuedJobs[]>) {
        const written: { repoId: number; runId: number }[] = [];
        const blocked: string[] = [];
        for (const { repository, runs, jobs } of await listQueued()) {
            this.upsertRepository(repository);
            for (const run of runs) {
                this.upsertRun(repository.id, run);
                blocked.push(...this.stopBlockedRun(repository.id, run.id));
            }
            for (const job of jobs.filter(hasRunnerLabel)) {
                const inserted = this.insertJob(
                    repository.id,
                    job,
                    "DO UPDATE SET status = excluded.status, queued_since = excluded.queued_since WHERE jobs.status = 'waiting' AND excluded.status = 'queued'"
                );
                if (inserted) written.push({ repoId: repository.id, runId: job.run_id });
            }
        }
        if (written.length) this.changed();
        for (const { repoId, runId } of written) this.signalRun(repoId, runId);
        await this.closeAll(blocked);
    }

    protected within<T>(call: PromiseLike<T>) {
        let timer: ReturnType<typeof setTimeout>;
        const expired = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Call timed out')), this.callTimeoutMs);
        });
        return Promise.race([call, expired]).finally(() => clearTimeout(timer));
    }

    protected recordExit(name: string) {
        this.markDown(name);
        this.ctx.storage.sql.exec('UPDATE launches SET exit_pending = 1 WHERE name = ? AND stopped_at IS NULL', name);
    }

    protected markDown(name: string) {
        const marked = this.ctx.storage.sql.exec(
            'UPDATE launches SET exited_at = ? WHERE name = ? AND stopped_at IS NULL AND exited_at IS NULL RETURNING name',
            Date.now(),
            name
        );
        if (marked.toArray().length) this.changed();
    }

    protected saveClaimedOutcomes() {
        this.ctx.storage.sql.exec(
            `UPDATE launches SET stop_reason = ${claimedOutcome('exited_at')}
            WHERE stopped_at IS NULL AND claimed_at IS NOT NULL AND exited_at IS NOT NULL AND stop_reason IS NULL`
        );
    }

    protected async reconcile() {
        const admitted = this.ctx.storage.transactionSync(() => this.admit());
        const launches = admitted.map((launch) => {
            const started = this.launch(launch)
                .finally(() => this.launching.delete(launch.name))
                .catch((error) => console.error(`Launch ${launch.name} failed`, error));
            this.launching.set(launch.name, started);
            return started;
        });
        if (admitted.length) {
            this.changed();
            this.signalQueuedRuns(admitted.map(({ label }) => label));
        }
        this.publish();
        await this.arm();
        await settle(launches);
        if (admitted.length) this.changed();
        await this.arm();
    }

    protected publish() {
        this.unpublished = true;
        this.publishing ??= (async () => {
            while (this.unpublished && !this.ctx.storage.kv.get('uninstalling')) {
                this.unpublished = false;
                await publishChecks({
                    storage: this.ctx.storage,
                    github: this.github,
                    retries: this.currentSettings().retries,
                    retryDelayMs,
                    within: (call) => this.within(call),
                });
            }
        })()
            .catch((error) => console.error('Checks were not published', error))
            .finally(() => {
                this.publishing = undefined;
                if (this.unpublished && !this.ctx.storage.kv.get('uninstalling')) this.publish();
            });
    }

    protected async arm() {
        if (this.draining) return;
        const { kv, sql } = this.ctx.storage;
        const tickAt = kv.get<number>('tick_at') ?? Date.now() + tickMs;
        kv.put('tick_at', tickAt);
        const resumeAt = kv.get<number>('registrations_resume_at') ?? 0;
        const { at } = sql
            .exec<{ at: number | null }>(
                `SELECT MIN(at) AS at FROM (
                    SELECT CASE
                        WHEN stop_requested_at IS NOT NULL THEN COALESCE(retry_at, stop_requested_at)
                        WHEN claimed_at IS NOT NULL THEN stop_by
                        ELSE MIN(COALESCE(retry_at, pickup_by), stop_by)
                    END AS at FROM launches WHERE stopped_at IS NULL
                    UNION ALL SELECT exited_at FROM launches WHERE stopped_at IS NULL AND exit_pending = 1
                    UNION ALL SELECT COALESCE(retry_at, stopped_at) FROM launches WHERE ${pendingCleanup}
                    UNION ALL SELECT next_launch_at FROM labels
                )`
            )
            .one();
        const next = Math.min(tickAt, kv.get<number>('recovery_at') ?? tickAt, at ?? tickAt, resumeAt > Date.now() ? resumeAt : tickAt);
        await this.within(this.ctx.storage.setAlarm(next));
    }

    protected persistDecisions() {
        const sql = this.ctx.storage.sql;
        const now = Date.now();
        const retryAt = now + retryDelayMs;
        sql.exec('UPDATE launches SET retry_at = NULL, exit_pending = NULL WHERE stopped_at IS NULL AND exit_pending = 1');
        sql.exec(
            `UPDATE launches SET stop_requested_at = exited_at, retry_at = NULL
            WHERE stopped_at IS NULL AND stop_requested_at IS NULL AND exited_at < stop_by`
        );
        sql.exec(
            `UPDATE launches SET stop_requested_at = ?, retry_at = NULL,
                stop_reason = CASE
                    WHEN claimed_at IS NULL AND runner_id IS NOT NULL AND pickup_by = stop_by THEN 'unclaimed_timeout'
                    ELSE 'lifetime_limit'
                END
            WHERE stopped_at IS NULL AND stop_requested_at IS NULL AND stop_by <= ?`,
            now,
            now
        );
        this.saveClaimedOutcomes();
        const stopping = sql
            .exec<{ name: string }>(
                `UPDATE launches SET retry_at = ?
                WHERE stopped_at IS NULL AND stop_requested_at IS NOT NULL AND (retry_at IS NULL OR retry_at <= ?)
                RETURNING name`,
                retryAt,
                now
            )
            .toArray();
        const expiring = sql
            .exec<{ name: string }>(
                `UPDATE launches SET retry_at = ?, stop_reason = CASE WHEN runner_id IS NOT NULL THEN 'unclaimed_timeout' END
                WHERE stopped_at IS NULL AND stop_requested_at IS NULL AND exited_at IS NULL AND claimed_at IS NULL AND pickup_by <= ?
                    AND (retry_at IS NULL OR retry_at <= ?)
                RETURNING name`,
                retryAt,
                now,
                now
            )
            .toArray();
        sql.exec('UPDATE labels SET next_launch_at = NULL WHERE next_launch_at <= ?', now);
        if (stopping.length) this.changed();
        return { stopping: stopping.map(({ name }) => name), expiring: new Set(expiring.map(({ name }) => name)) };
    }

    protected async maintain({ stopping, expiring }: { stopping: string[]; expiring: Set<string> }) {
        await settle(stopping.map((name) => this.close(name)));
        const live = this.ctx.storage.sql
            .exec<LiveLaunch>('SELECT name, runner_id FROM launches WHERE stopped_at IS NULL AND stop_requested_at IS NULL')
            .toArray();
        await settle(live.map((launch) => this.inspect(launch, expiring.has(launch.name))));
        await this.cleanup();
    }

    protected async inspect({ name, runner_id }: LiveLaunch, expiring: boolean) {
        if (!this.launching.has(name) && (runner_id === null || !(await this.running(name)))) {
            this.markDown(name);
            const requested = this.requestStop(name);
            this.saveClaimedOutcomes();
            if (requested) await this.close(name);
            return;
        }
        if (!expiring || runner_id === null) return;
        const removed =
            this.unclaimed(name) &&
            (await this.deregister(name).then(
                () => true,
                (error) => console.error(`Runner ${name} was not removed`, error)
            ));
        if (removed && this.requestStop(name, 'unclaimed_timeout')) await this.close(name);
        else this.forgetExpiry(name);
    }

    protected forgetExpiry(name: string) {
        this.ctx.storage.sql.exec(
            'UPDATE launches SET stop_reason = NULL WHERE name = ? AND stop_requested_at IS NULL AND exited_at IS NULL AND stopped_at IS NULL',
            name
        );
    }

    protected running(name: string) {
        return this.within(this.env.RUNNERS.getByName(name).isRunning()).then(
            (running) => running,
            (error) => {
                console.error(`Runner ${name} could not be probed`, error);
                return true;
            }
        );
    }

    protected unclaimed(name: string) {
        return (
            this.ctx.storage.sql
                .exec('SELECT 1 FROM launches WHERE name = ? AND claimed_at IS NULL AND stopped_at IS NULL AND stop_requested_at IS NULL', name)
                .toArray().length > 0
        );
    }

    protected requestStop(name: string, reason: StopReason | null = null) {
        const now = Date.now();
        const requested =
            this.ctx.storage.sql
                .exec(
                    `UPDATE launches SET stop_requested_at = COALESCE(stop_requested_at, ?), stop_reason = COALESCE(stop_reason, ?),
                        retry_at = CASE WHEN retry_at > ? THEN retry_at ELSE ? END
                    WHERE name = ? AND stopped_at IS NULL AND (claimed_at IS NULL OR ? IS NOT 'unclaimed_timeout') RETURNING name`,
                    now,
                    reason,
                    now,
                    now + retryDelayMs,
                    name,
                    reason
                )
                .toArray().length > 0;
        if (requested) this.changed();
        return requested;
    }

    protected async close(name: string) {
        const { sql } = this.ctx.storage;
        const stopping = () =>
            sql
                .exec<StoppingLaunch>(
                    'SELECT runner_id, claimed_at, stop_reason, cleanup, stop_by FROM launches WHERE name = ? AND stopped_at IS NULL',
                    name
                )
                .toArray()[0];
        const target = stopping();
        if (!target) return;
        await this.within(this.env.RUNNERS.getByName(name).stop(target.stop_by));
        const stoppedAt = Date.now();
        if (!(await this.running(name))) this.markDown(name);
        const launch = stopping();
        if (!launch) return;
        if (launch.claimed_at === null && launch.runner_id !== null && launch.cleanup === null && launch.stop_reason !== 'lifetime_limit') {
            await this.deregister(name);
        }
        this.ctx.storage.transactionSync(() => {
            const stopped = sql.exec(
                'UPDATE launches SET stopped_at = COALESCE(exited_at, ?), retry_at = NULL WHERE name = ? AND stopped_at IS NULL RETURNING name',
                stoppedAt,
                name
            );
            if (!stopped.toArray().length) return;
            const closed = sql
                .exec<ClosedLaunch>(
                    `UPDATE launches SET stop_reason = CASE
                        WHEN stop_reason IN ('lifetime_limit', 'abandoned', 'mismatched') THEN stop_reason
                        WHEN claimed_at IS NULL THEN COALESCE(stop_reason, 'failed_to_start')
                        ELSE ${claimedOutcome('stopped_at')}
                    END
                    WHERE name = ?
                    RETURNING repo_id, label, runner_id, launched_at, claimed_at, stop_reason, cleanup`,
                    name
                )
                .one();
            this.countFailure(closed);
        });
        this.changed();
        this.publishLive([liveKeys.runnerOutput], 'everyone');
        this.publishClaimedRecords(name);
    }

    protected countFailure({ repo_id, label, runner_id, launched_at, claimed_at, stop_reason, cleanup }: ClosedLaunch) {
        if (claimed_at !== null || !retryableReasons.some((reason) => reason === stop_reason)) return;
        if (runner_id !== null && cleanup !== 'removed') return;
        const { sql } = this.ctx.storage;
        const [state] = sql
            .exec<{ failures: number; last_counted_at: number | null }>(
                'SELECT failures, last_counted_at FROM labels WHERE repo_id = ? AND label = ?',
                repo_id,
                label
            )
            .toArray();
        if (state && launched_at <= state.last_counted_at!) return;
        const { retries } = this.currentSettings();
        if (stop_reason === 'unclaimed_timeout') {
            const missed = sql.exec(
                `UPDATE jobs SET misses = misses + 1
                WHERE repo_id = ? AND label = ? AND status = 'queued' AND queued_since <= ? AND misses <= ? RETURNING job_id`,
                repo_id,
                label,
                launched_at,
                retries
            );
            if (!missed.toArray().length) return;
        }
        this.backOff(repo_id, label, state?.failures ?? 0);
    }

    protected backOff(repoId: number, label: string, previous: number) {
        const failures = previous + 1;
        const now = Date.now();
        this.ctx.storage.sql.exec(
            `INSERT INTO labels (repo_id, label, failures, last_counted_at, next_launch_at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (repo_id, label) DO UPDATE SET failures = excluded.failures, last_counted_at = excluded.last_counted_at,
                next_launch_at = excluded.next_launch_at`,
            repoId,
            label,
            failures,
            now,
            now + (failures > this.currentSettings().retries ? backoffCapMs : Math.min(retryDelayMs * failures, backoffCapMs))
        );
    }

    protected liveLabel(repoId: number, name: string | null) {
        return this.ctx.storage.sql
            .exec<{ label: string }>('SELECT label FROM launches WHERE repo_id = ? AND name = ? AND stopped_at IS NULL', repoId, name)
            .toArray()[0]?.label;
    }

    protected blockedFork(repoId: number, runId: number) {
        if (this.currentSettings().forks) return false;
        return this.ctx.storage.sql.exec<{ fork: number | null }>(`SELECT ${latestFork('?1', '?2')} AS fork`, repoId, runId).one().fork === 1;
    }

    protected requestForcedStop(name: string) {
        const forced = this.ctx.storage.sql.exec(
            "UPDATE launches SET stop_reason = 'mismatched' WHERE name = ? AND stopped_at IS NULL AND stop_reason IS NOT 'mismatched' RETURNING name",
            name
        );
        return forced.toArray().length > 0 && this.requestStop(name, 'mismatched');
    }

    protected stopMismatched(repoId: number, { runner_name, run_id }: WorkflowJob) {
        const label = this.liveLabel(repoId, runner_name);
        if (!label || (parseLabel(label)!.runId === String(run_id) && !this.blockedFork(repoId, run_id))) return [];
        const { sql } = this.ctx.storage;
        if (!this.requestForcedStop(runner_name!)) return [];
        sql.exec('UPDATE launches SET claimed_at = COALESCE(claimed_at, ?) WHERE name = ?', Date.now(), runner_name);
        const [state] = sql.exec<{ failures: number }>('SELECT failures FROM labels WHERE repo_id = ? AND label = ?', repoId, label).toArray();
        this.backOff(repoId, label, state?.failures ?? 0);
        return [runner_name!];
    }

    protected stopBlockedRun(repoId: number, runId: number) {
        if (!this.blockedFork(repoId, runId)) return [];
        const prefix = `cloudflare=${runId}/`;
        return this.ctx.storage.sql
            .exec<{ name: string }>(
                'SELECT name FROM launches WHERE repo_id = ? AND substr(label, 1, ?) = ? AND stopped_at IS NULL',
                repoId,
                prefix.length,
                prefix
            )
            .toArray()
            .map(({ name }) => name)
            .filter((name) => this.requestForcedStop(name));
    }

    protected async closeAll(names: string[]) {
        await settle(names.map((name) => this.close(name)));
    }

    protected async cleanup() {
        const now = Date.now();
        const stopped = this.ctx.storage.sql
            .exec<{ name: string }>(
                `UPDATE launches SET retry_at = ? WHERE ${pendingCleanup} AND (retry_at IS NULL OR retry_at <= ?) RETURNING name`,
                now + retryDelayMs,
                now
            )
            .toArray();
        await settle(stopped.map(({ name }) => this.deregister(name)));
    }

    protected async deregister(name: string) {
        const sql = this.ctx.storage.sql;
        const { runner_id, repository } = sql
            .exec<{ runner_id: number; repository: string }>(
                `SELECT runner_id, full_name AS repository FROM launches JOIN repositories ON repositories.repo_id = launches.repo_id
                WHERE name = ?`,
                name
            )
            .one();
        const [owner, repo] = repository.split('/');
        const deletion = await this.within(this.github.deleteRunner({ owner, repo, runnerId: runner_id }));
        sql.exec('UPDATE launches SET cleanup = ? WHERE name = ?', deletion === 'deleted' ? 'removed' : 'absent', name);
        this.publishLive([liveKeys.snapshot], 'everyone');
    }

    protected admit() {
        const sql = this.ctx.storage.sql;
        const now = Date.now();
        if (!this.github.connected || this.ctx.storage.kv.get('uninstalling')) return [];
        if ((this.ctx.storage.kv.get<number>('registrations_resume_at') ?? 0) > now) return [];
        const { concurrent, unclaimed, lifetime, retries, forks, spendingCap } = this.currentSettings();
        if (this.capReached(spendingCap)) return [];
        const live = sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM launches WHERE stopped_at IS NULL').one().total;
        let free = Math.min(concurrent - live, registrationsPerWindow - this.recentRegistrations(now).length);
        const labels = sql
            .exec<{ repo_id: number; label: string; repository: string; wanted: number; failures: number }>(
                `SELECT jobs.repo_id, jobs.label, repositories.full_name AS repository, COALESCE(labels.failures, 0) AS failures, COUNT(*) - (
                    SELECT COUNT(*) FROM launches
                    WHERE launches.repo_id = jobs.repo_id AND launches.label = jobs.label AND claimed_at IS NULL AND stopped_at IS NULL
                ) AS wanted
                FROM jobs
                JOIN repositories ON repositories.repo_id = jobs.repo_id
                LEFT JOIN labels ON labels.repo_id = jobs.repo_id AND labels.label = jobs.label
                WHERE jobs.status = 'queued' AND jobs.misses <= ? AND (labels.next_launch_at IS NULL OR labels.next_launch_at <= ?)
                    AND (? OR ${latestFork('jobs.repo_id', 'jobs.run_id')} = 0)
                GROUP BY jobs.repo_id, jobs.label
                ORDER BY MIN(jobs.queued_at)`,
                retries,
                now,
                Number(forks)
            )
            .toArray();
        const admitted: Admitted[] = [];
        const lifetimeMs = lifetime * 60_000;
        for (const { repo_id, label, repository, wanted, failures } of labels) {
            const paused = failures > retries;
            const instance = parseLabel(label)!.profile;
            let count = Math.min(wanted, free, paused ? 1 : free);
            if (paused && count > 0) {
                sql.exec('UPDATE labels SET next_launch_at = ? WHERE repo_id = ? AND label = ?', now + backoffCapMs, repo_id, label);
            }
            for (; count > 0; count--, free--) {
                const name = `runner-${crypto.randomUUID()}`;
                sql.exec(
                    'INSERT INTO launches (name, repo_id, label, profile, launched_at, pickup_by, stop_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    name,
                    repo_id,
                    label,
                    instance,
                    now,
                    now + unclaimed * 60_000,
                    now + lifetimeMs
                );
                admitted.push({ name, label, repository, instance, lifetimeMs });
            }
        }
        return admitted;
    }

    protected capReached(cap: number | null) {
        const spending = readSpending(this.ctx.storage.sql, cap, Date.now());
        return spending !== null && spending.spent >= spending.cap;
    }

    protected release(name: string) {
        this.ctx.storage.sql.exec('UPDATE launches SET stopped_at = ?, retry_at = NULL WHERE name = ? AND stopped_at IS NULL', Date.now(), name);
        this.changed();
    }

    protected recentRegistrations(now: number) {
        return (this.ctx.storage.kv.get<number[]>('registrations') ?? []).filter((at) => at > now - registrationWindowMs);
    }

    protected async launch({ name, label, repository, instance, lifetimeMs }: Admitted) {
        const [owner, repo] = repository.split('/');
        const requestedAt = Date.now();
        this.ctx.storage.kv.put('registrations', [...this.recentRegistrations(requestedAt), requestedAt]);
        const { runnerId, encodedJitConfig } = await this.within(this.github.jitConfig({ owner, repo, name, labels: [label] })).catch((error) => {
            const delay = rateLimitDelay(error);
            if (delay === undefined) this.recordExit(name);
            else this.deferRegistrations(name, delay);
            throw error;
        });
        const { stop_by } = this.ctx.storage.sql
            .exec<{ stop_by: number }>('UPDATE launches SET runner_id = ? WHERE name = ? RETURNING stop_by', runnerId, name)
            .one();
        const releases = this.ctx.storage.kv.get<RunnerRelease[]>('runner_releases') ?? [];
        const download = runnerDownload(runnerVersion, releases, new Date().toISOString(), this.currentSettings().unclaimed);
        if (this.capReached(this.currentSettings().spendingCap)) return this.release(name);
        const { sql } = this.ctx.storage;
        sql.exec('UPDATE launches SET started_at = ? WHERE name = ? AND stopped_at IS NULL AND stop_requested_at IS NULL', Date.now(), name);
        await this.within(this.env.RUNNERS.getByName(name).start(encodedJitConfig, instance, lifetimeMs, stop_by, download)).catch(async (error) => {
            if (!(await this.running(name))) {
                sql.exec('UPDATE launches SET started_at = NULL WHERE name = ?', name);
                this.recordExit(name);
            }
            throw error;
        });
    }

    protected deferRegistrations(name: string, delay: number) {
        const { kv, sql } = this.ctx.storage;
        sql.exec('DELETE FROM launches WHERE name = ?', name);
        kv.put('registrations_resume_at', Math.max(kv.get<number>('registrations_resume_at') ?? 0, Date.now() + delay));
        this.changed();
    }

    protected applyJob(repositoryId: number, job: WorkflowJob) {
        this.insertJob(repositoryId, job, advanceJob);
        if (job.status === 'in_progress' || job.status === 'completed') this.claimLaunch(repositoryId, job);
        if (job.status === 'completed') this.finishLaunch(repositoryId, job);
    }

    protected finishLaunch(repositoryId: number, { runner_id, steps }: WorkflowJob) {
        const { sql } = this.ctx.storage;
        if (steps.some((step) => step.status !== 'completed')) {
            sql.exec(
                "UPDATE launches SET stop_reason = 'abandoned' WHERE repo_id = ? AND runner_id = ? AND COALESCE(stop_reason, '') NOT IN ('lifetime_limit', 'mismatched')",
                repositoryId,
                runner_id
            );
        }
        sql.exec(
            `UPDATE launches SET stop_requested_at = ?, retry_at = NULL
            WHERE repo_id = ? AND runner_id = ? AND stopped_at IS NULL AND stop_requested_at IS NULL`,
            Date.now(),
            repositoryId,
            runner_id
        );
    }

    protected claimLaunch(repositoryId: number, { runner_id }: WorkflowJob) {
        const { sql } = this.ctx.storage;
        const [claimed] = sql
            .exec<{ label: string }>(
                'UPDATE launches SET claimed_at = ? WHERE repo_id = ? AND runner_id = ? AND claimed_at IS NULL RETURNING label',
                Date.now(),
                repositoryId,
                runner_id
            )
            .toArray();
        if (claimed) {
            sql.exec('UPDATE labels SET failures = 0, next_launch_at = NULL WHERE repo_id = ? AND label = ?', repositoryId, claimed.label);
        }
        sql.exec(
            `UPDATE launches SET stop_reason = ${claimedOutcome('stopped_at')}
            WHERE repo_id = ? AND runner_id = ? AND stopped_at IS NOT NULL AND stop_reason NOT IN ('lifetime_limit', 'abandoned', 'completed', 'mismatched')`,
            repositoryId,
            runner_id
        );
    }

    protected currentSettings(): Limits {
        return { ...releaseLimits, ...this.ctx.storage.kv.get<Limits>('settings') };
    }

    protected upsertRepository({ id, full_name }: Repository, installed = false) {
        this.ctx.storage.sql.exec(
            `INSERT INTO repositories (repo_id, full_name, installed) VALUES (?, ?, ?)
            ON CONFLICT (repo_id) DO UPDATE SET full_name = excluded.full_name,
                installed = CASE WHEN ? THEN 1 ELSE repositories.installed END`,
            id,
            full_name,
            Number(installed),
            Number(installed)
        );
    }

    protected pruneExpired(now: number) {
        const { kv, sql } = this.ctx.storage;
        if (now - (kv.get<number>('pruned_at') ?? 0) < memberReviewMs) return;
        kv.put('pruned_at', now);
        sql.exec('DELETE FROM session WHERE expires_at <= ?', now);
        sql.exec('DELETE FROM verification WHERE expires_at <= ?', now);
        sql.exec('DELETE FROM rate_limit WHERE last_request <= ?', now - rateLimitRetentionMs);
        sql.exec('DELETE FROM attempts WHERE at <= ?', now - attemptWindowMs);
        sql.exec('DELETE FROM claim WHERE expires_at <= ?', now);
        sql.exec('DELETE FROM setup_code WHERE expires_at <= ?', now);
        sql.exec('DELETE FROM github_states WHERE expires_at <= ?', now);
        sql.exec("DELETE FROM email_sends WHERE type IN ('weekly', 'daily') AND claimed_at <= ?", now - emailSendRetentionMs);
    }

    protected once(delivery: string, write: () => void) {
        const storage = this.ctx.storage;
        return storage.transactionSync(() => {
            const now = Date.now();
            const recorded = storage.sql.exec(
                'INSERT INTO deliveries (id, received_at) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id',
                delivery,
                now
            );
            if (!recorded.toArray().length) return false;
            storage.sql.exec(
                'DELETE FROM deliveries WHERE id IN (SELECT id FROM deliveries WHERE received_at <= ? LIMIT 500)',
                now - deliveryRetentionMs
            );
            write();
            return true;
        });
    }

    protected insertJob(repositoryId: number, job: WorkflowJob, onConflict: string) {
        const pending = job.status === 'queued' || job.status === 'waiting';
        return this.ctx.storage.sql.exec(
            `INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, label, html_url, status, conclusion, queued_at, started_at, completed_at, runner_id,
                queued_since, workflow_name, head_branch,
                head_sha)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (repo_id, job_id, attempt) ${onConflict}`,
            repositoryId,
            job.id,
            job.run_attempt,
            job.run_id,
            job.name,
            job.labels[0],
            job.html_url,
            job.status,
            job.conclusion,
            Date.parse(job.created_at),
            pending ? null : job.started_at && Date.parse(job.started_at),
            job.completed_at && Date.parse(job.completed_at),
            job.runner_id,
            job.status === 'queued' ? Date.now() : null,
            job.workflow_name,
            job.head_branch,
            job.head_sha
        ).rowsWritten;
    }

    protected upsertRun(repositoryId: number, run: WorkflowRun) {
        this.ctx.storage.sql.exec(
            `INSERT INTO runs (repo_id, run_id, attempt, head_branch, head_sha, event, actor, title, workflow_path, pr_number, fork)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (repo_id, run_id, attempt) DO UPDATE SET title = COALESCE(excluded.title, runs.title),
                pr_number = COALESCE(excluded.pr_number, runs.pr_number), fork = excluded.fork`,
            repositoryId,
            run.id,
            run.run_attempt,
            run.head_branch,
            run.head_sha,
            run.event,
            run.actor?.login ?? null,
            run.display_title ?? null,
            run.path,
            run.pull_requests[0]?.number ?? null,
            Number(pullRequestEvents.includes(run.event) && run.head_repository?.id !== repositoryId)
        );
    }

    protected storeSetupCode() {
        const code = createSetupCode();
        const now = Date.now();
        this.ctx.storage.sql.exec('DELETE FROM setup_code WHERE expires_at <= ?', now);
        this.ctx.storage.sql.exec('INSERT INTO setup_code (hash, expires_at) VALUES (?, ?)', digest(code), now + codeLifetimeMs);
        return code;
    }

    protected attempt(key: string) {
        const now = Date.now();
        const sql = this.ctx.storage.sql;
        sql.exec('DELETE FROM attempts WHERE at <= ?', now - attemptWindowMs);
        if (sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM attempts WHERE key = ?', key).one().total >= attemptLimit) return false;
        sql.exec('INSERT INTO attempts (key, at) VALUES (?, ?)', key, now);
        return true;
    }

    protected resetOwner(version: string) {
        const storage = this.ctx.storage;
        const reset = storage.transactionSync(() => {
            const recorded = storage.sql.exec('INSERT INTO reset_versions (version) VALUES (?) ON CONFLICT DO NOTHING RETURNING version', version);
            if (!recorded.toArray().length) return false;
            for (const table of [user, verification, invite, rateLimit, setupCode, claims, attempts, githubStates]) this.db.delete(table).run();
            return true;
        });
        if (reset) this.closeSockets(this.ctx.getWebSockets());
    }
}
