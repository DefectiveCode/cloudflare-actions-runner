import { RequestError } from '@octokit/request-error';
import { serializeSignedCookie } from 'better-call';
import { sessionCookie } from '../app/lib/session';
import { Runner } from '../app/server/container';
export { RunnerLog } from '../app/server/runner-log';
import { Coordinator, type QueuedJobs } from '../app/server/coordinator';
import { type CheckRequest, type Delivery, type GitHubClient, type JitRequest } from '../app/server/github';
import { route } from '../app/server/route';
import { readReport } from '../app/server/report';
import type { ReportWindow } from '../app/lib/schedule';
import type { Env } from '../app/server/env';
import { installationId, repository, webhookSecret } from './payloads';

export { Coordinator as Controller };

export class TestCoordinator extends Coordinator {
    protected passes = 0;
    protected trusting = true;

    async awaitRuns() {
        this.trusting = false;
    }

    protected admit() {
        if (!this.trusting) return super.admit();
        const { sql } = this.ctx.storage;
        sql.exec(
            `INSERT INTO runs (repo_id, run_id, attempt, fork) SELECT DISTINCT repo_id, run_id, 0, 0 FROM jobs
            WHERE status = 'queued' AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id)`
        );
        const admitted = super.admit();
        sql.exec('DELETE FROM runs WHERE attempt = 0');
        return admitted;
    }

    async backfill(queued: QueuedJobs[]) {
        await this.backfillQueued(async () => queued);
        await this.reconcile();
    }

    async idle() {
        await this.passing?.catch(() => {});
    }

    async tick() {
        await this.idle();
        await this.alarm();
    }

    async limitCalls(ms: number) {
        this.callTimeoutMs = ms;
    }

    async join() {
        await this.alarm();
    }

    async passCount() {
        return this.passes;
    }

    protected async pass() {
        this.passes++;
        await super.pass();
    }

    async armed() {
        return this.ctx.storage.getAlarm();
    }

    async install(repositories: string[]) {
        this.ctx.storage.sql.exec(
            "INSERT INTO app (id, app_id, slug, owner, client_id, client_secret, private_key, webhook_secret, installation_id) VALUES (1, 1, 'runner-test', 'DefectiveCode', 'client', 'secret', 'key', ?, ?)",
            webhookSecret,
            installationId
        );
        this.ctx.storage.sql.exec('UPDATE repositories SET installed = 0 WHERE installed = 1');
        for (const [index, fullName] of repositories.entries()) {
            this.upsertRepository({ id: fullName === repository.full_name ? repository.id : index + 1, full_name: fullName }, true);
        }
    }

    async upgradeFor(release: object | null) {
        this.ctx.storage.kv.put('product_release', release);
        return this.availableUpgrade();
    }

    async setClock(at: string) {
        const now = Date.parse(at);
        Date.now = () => now;
    }

    async markStarted(name: string) {
        this.ctx.storage.sql.exec('UPDATE launches SET started_at = launched_at WHERE name = ?', name);
    }

    async seedRegistrations(count: number, at: number) {
        this.ctx.storage.kv.put('registrations', Array(count).fill(at));
    }

    async makeTickDue() {
        this.ctx.storage.kv.put('tick_at', 0);
    }

    protected broken = false;

    async breakAlarm(broken: boolean) {
        this.broken = broken;
    }

    protected async maintain(decisions: { stopping: string[]; expiring: Set<string> }) {
        if (this.broken) throw new Error('Alarm fixture failure');
        await super.maintain(decisions);
    }
}

export class AdmissionCoordinator extends TestCoordinator {
    protected requested: JitRequest[] = [];
    protected failures = 0;
    protected deliveryLog: Delivery[] = [];
    protected redelivered: number[] = [];
    protected listedSince: number[] = [];
    protected failingRedelivery?: number;
    protected deliveryLimit = 2000;
    protected undeliverable: string[] = [];
    protected payloads = new Map<string, object>();
    protected throttled?: { status: number; headers: Record<string, string> };
    protected jitConfig?: string;
    protected deleted: number[] = [];
    protected refusing = false;
    protected attempted = 0;
    protected duringDelete?: () => Promise<void>;
    protected holdingDelete?: PromiseWithResolvers<void>;
    protected holding?: PromiseWithResolvers<void>;
    protected releaseChecks = 0;
    protected failingReleases = false;
    protected productHidden = false;
    protected holdingReleases?: PromiseWithResolvers<void>;
    protected removals?: string[];
    protected checkRequests: CheckRequest[] = [];
    protected checkOutcomes: ('refused' | 'error' | 'sent')[] = [];
    protected holdingCheck?: PromiseWithResolvers<void>;

    protected github: GitHubClient = {
        connected: true,
        jitConfig: async (request) => {
            this.requested.push(request);
            if (this.throttled) {
                const { status, headers } = this.throttled;
                throw new RequestError('You have exceeded a secondary rate limit', status, {
                    request: { method: 'POST', url: 'https://api.github.com', headers: {} },
                    response: { status, url: 'https://api.github.com', headers, data: {} },
                });
            }
            if (this.failures > 0) {
                this.failures--;
                throw new Error('JIT refused');
            }
            const runnerId = this.requested.filter(({ repo }) => request.repo === 'renamed' || repo === request.repo).length;
            if (this.holding) await this.holding.promise;
            return { runnerId, encodedJitConfig: this.jitConfig ?? `jit-${request.name}` };
        },
        deleteRunner: async ({ runnerId }) => {
            this.attempted++;
            this.removals?.push(`runner ${runnerId} with ${await this.containersRunning()} containers running`);
            await this.duringDelete?.();
            if (this.holdingDelete) await this.holdingDelete.promise;
            if (this.refusing) throw new Error('Runner is busy');
            if (this.deleted.includes(runnerId)) return 'absent';
            this.deleted.push(runnerId);
            return 'deleted';
        },
        queuedJobs: async () => [],
        webhookDeliveries: async (since, cursor) => {
            this.listedSince.push(since);
            const newest = [...this.deliveryLog].sort((a, b) => Date.parse(b.delivered_at) - Date.parse(a.delivered_at));
            const from = Number(cursor ?? 0);
            const to = from + this.deliveryLimit;
            return { deliveries: newest.slice(from, to), next: to < newest.length ? String(to) : undefined };
        },
        redeliver: async (deliveryId) => {
            if (deliveryId === this.failingRedelivery) throw new Error('Redelivery refused');
            this.redelivered.push(deliveryId);
            const original = this.deliveryLog.find(({ id }) => id === deliveryId)!;
            const failing = this.undeliverable.includes(original.guid);
            this.deliveryLog.push({
                ...original,
                id: 1000 + this.deliveryLog.length,
                redelivery: true,
                status_code: failing ? 502 : 204,
                delivered_at: new Date().toISOString(),
            });
            const job = this.payloads.get(original.guid);
            if (job && !failing) await this.recordJob(original.guid, repository, job as never);
        },
        findUser: async () => null,
        productRelease: async () =>
            this.productHidden
                ? null
                : { version: '999.0.0', url: 'https://github.com/DefectiveCode/cloudflare-actions-runner/releases/tag/v999.0.0' },
        runnerReleases: async () => {
            this.releaseChecks++;
            if (this.holdingReleases) await this.holdingReleases.promise;
            if (this.failingReleases) throw new Error('Releases unavailable');
            return [{ version: '999.0.0', publishedAt: new Date().toISOString() }];
        },
        access: async () => ({ checks: [], installationUrl: '' }),
        organizationMembership: async () => 'not_member',
        githubLogin: async () => null,
        publishCheck: async (request) => {
            this.checkRequests.push(request);
            const outcome = this.checkOutcomes.shift();
            if (this.holdingCheck) await this.holdingCheck.promise;
            if (outcome === 'error') throw new Error('GitHub is unavailable');
            return outcome === 'refused' ? undefined : (request.checkRunId ?? 700 + this.checkRequests.length);
        },
        uninstall: async () => {
            this.removals?.push('installation');
            return 'deleted';
        },
    };

    protected async containersRunning() {
        const names = this.ctx.storage.sql.exec<{ name: string }>('SELECT name FROM launches').toArray();
        const running = await Promise.all(names.map(({ name }) => this.env.RUNNERS.getByName(name).isRunning()));
        return running.filter(Boolean).length;
    }

    async restart() {
        this.ctx.abort();
    }

    async seedReleases(releases: object[]) {
        this.ctx.storage.kv.put('runner_releases', releases);
    }

    async hideProduct() {
        this.productHidden = true;
        this.ctx.storage.kv.put('product_next_check', 0);
    }

    async failReleases() {
        this.failingReleases = true;
    }

    async holdReleases() {
        this.holdingReleases = Promise.withResolvers();
    }

    async releaseReleases() {
        this.holdingReleases!.resolve();
        this.holdingReleases = undefined;
    }

    async releasesSettled() {
        await (this as unknown as { checkingReleases?: Promise<void> }).checkingReleases;
    }

    async releaseCheckDueIn() {
        return this.ctx.storage.kv.get<number>('releases_next_check')! - Date.now();
    }

    async expireReleaseCheck() {
        this.ctx.storage.kv.put('releases_next_check', 0);
    }

    async releaseCheckCount() {
        return this.releaseChecks;
    }

    async watchRemovals() {
        this.removals = [];
    }

    async removed() {
        return this.removals!;
    }

    async stored() {
        const tables = this.ctx.storage.sql
            .exec<{ name: string }>(
                "SELECT name FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'virtual') AND name NOT GLOB '[_]cf*' AND name NOT GLOB 'sqlite*' AND name <> '__drizzle_migrations'"
            )
            .toArray();
        const rows = tables.reduce(
            (total, { name }) => total + this.ctx.storage.sql.exec<{ rows: number }>(`SELECT COUNT(*) AS rows FROM ${name}`).one().rows,
            0
        );
        return { rows, keys: [...this.ctx.storage.kv.list()].map(([key]) => key), alarm: await this.ctx.storage.getAlarm() };
    }

    async checks() {
        while (this.publishing) await this.publishing;
        return this.checkRequests;
    }

    async answerChecks(...outcomes: ('refused' | 'error' | 'sent')[]) {
        this.checkOutcomes = outcomes;
    }

    async holdCheck() {
        this.holdingCheck = Promise.withResolvers();
    }

    async releaseCheck() {
        this.holdingCheck!.resolve();
        this.holdingCheck = undefined;
    }

    async skipCheckBackoff() {
        const { kv } = this.ctx.storage;
        for (const [name, record] of [...kv.list<object>({ prefix: 'check:' })]) kv.put(name, { ...record, retryAt: undefined });
    }

    async recordDeliveries(deliveries: Delivery[]) {
        this.deliveryLog.push(...deliveries);
    }

    async refuseRedelivery(deliveryId?: number) {
        this.failingRedelivery = deliveryId;
    }

    async failDeliveries(guids: string[]) {
        this.undeliverable = guids;
    }

    async carry(guid: string, job: object) {
        this.payloads.set(guid, job);
    }

    async pageDeliveries(limit: number) {
        this.deliveryLimit = limit;
    }

    async redeliveries() {
        const progress = this.ctx.storage.kv.get<{ since: number; failed: object }>('deliveries');
        return {
            redelivered: this.redelivered,
            listedSince: this.listedSince,
            cursor: progress?.since,
            pending: Object.keys(progress?.failed ?? {}),
        };
    }

    async throttleJit(status?: number, headers: Record<string, string> = {}) {
        this.throttled = status ? { status, headers } : undefined;
    }

    async failJit(count: number) {
        this.failures = count;
    }

    async issueJit(config: string) {
        this.jitConfig = config;
    }

    async requests() {
        return this.requested;
    }

    async refuseDelete(refusing: boolean) {
        this.refusing = refusing;
    }

    async forgetRunner(runnerId: number) {
        this.deleted.push(runnerId);
    }

    async deleteAttempts() {
        return this.attempted;
    }

    async deletions() {
        return this.deleted;
    }

    async holdDelete() {
        this.holdingDelete = Promise.withResolvers();
    }

    async releaseDelete() {
        this.holdingDelete!.resolve();
        this.holdingDelete = undefined;
    }

    async claimDuringDelete(job: object) {
        this.duringDelete = async () => {
            this.duringDelete = undefined;
            await this.recordJob('claimed-during-delete', repository, job as never);
        };
    }

    async holdJit() {
        this.holding = Promise.withResolvers();
    }

    async releaseJit() {
        this.holding!.resolve();
        this.holding = undefined;
    }
}

type MailResult = 'sent' | 'refused' | 'unonboarded' | 'hung';

class Outbox {
    messages: EmailMessageBuilder[] = [];
    next: MailResult[] = [];

    async send(message: EmailMessageBuilder) {
        const delivery = this.next.shift() ?? 'sent';
        if (delivery === 'unonboarded') {
            throw Object.assign(new Error('email from example.com not allowed because domain is not owned by the same account'), {
                code: 'E_SENDER_DOMAIN_NOT_AVAILABLE',
            });
        }
        if (delivery === 'refused') throw Object.assign(new Error('Quota reached'), { code: 'E_DAILY_LIMIT_EXCEEDED' });
        this.messages.push(message);
        if (delivery === 'hung') await new Promise(() => {});
        return { messageId: crypto.randomUUID() };
    }
}

export class MailCoordinator extends TestCoordinator {
    protected outbox: Outbox;

    constructor(ctx: DurableObjectState, env: Env) {
        const outbox = new Outbox();
        super(ctx, { ...env, EMAIL: outbox as unknown as SendEmail });
        this.outbox = outbox;
    }

    protected interruption?: { userId: string; change: (due: { type: string; period: string }) => Promise<unknown> };

    protected mailer() {
        const mailer = super.mailer();
        const target = mailer as unknown as { prepare: (...args: unknown[]) => Promise<unknown> };
        const prepare = target.prepare.bind(mailer);
        target.prepare = async (...args) => {
            const prepared = await prepare(...args);
            const interruption = this.interruption;
            if (interruption?.userId !== args[2]) return prepared;
            this.interruption = undefined;
            await interruption!.change(args[0] as { type: string; period: string });
            return prepared;
        };
        return mailer;
    }

    async overtakePreparation(userId: string, status: 'sending' | 'sent', then: 'finishes' | 'fails') {
        this.interruption = {
            userId,
            change: async ({ type, period }) => {
                this.ctx.storage.sql.exec(
                    'INSERT INTO email_sends (type, period, user_id, status, attempts, claimed_at) VALUES (?, ?, ?, ?, 1, 1)',
                    type,
                    period,
                    userId,
                    status
                );
                if (then === 'fails') throw new Error('Rendering failed');
            },
        };
    }

    async interruptPreparation(userId: string, change: 'removed' | 'unsubscribed' | 'unconfirmed' | 'readdressed' | 'sender') {
        const write = (statement: string) => async () => this.ctx.storage.sql.exec(statement, userId);
        const changes = {
            removed: () => this.removeMember('session-ada', userId),
            unsubscribed: write('UPDATE email_recipients SET weekly = 0 WHERE user_id = ?'),
            unconfirmed: write('UPDATE email_recipients SET verified_at = NULL WHERE user_id = ?'),
            readdressed: write("UPDATE email_recipients SET address = 'elsewhere@example.com' WHERE user_id = ?"),
            sender: () => this.saveEmailSender('session-ada', 'untested.example', 'UTC'),
        };
        this.interruption = { userId, change: changes[change] };
    }

    async addMember(id: string, role: 'admin' | 'viewer') {
        this.ctx.storage.sql.exec(
            'INSERT INTO user (id, name, email, role, contact_email) VALUES (?, ?, ?, ?, ?)',
            id,
            id,
            `${id}@github.invalid`,
            role,
            `public-${id}@example.com`
        );
        this.ctx.storage.sql.exec(
            'INSERT INTO session (id, token, user_id, expires_at) VALUES (?, ?, ?, ?)',
            `session-${id}`,
            `token-${id}`,
            id,
            Date.now() + 86_400_000
        );
    }

    async storedSender() {
        return this.ctx.storage.kv.get<object>('email');
    }

    async enabledSinceForever() {
        const settings = this.ctx.storage.kv.get<object>('email');
        this.ctx.storage.kv.put('email', { ...settings, enabledAt: 1 });
    }

    async deliveries(...next: MailResult[]) {
        this.outbox.next = next;
    }

    async takeMail() {
        return this.outbox.messages.splice(0);
    }

    async mailAt(now: number) {
        await this.sendReports(now);
    }

    async startMail(now: number) {
        void this.sendReports(now);
        while (!this.outbox.messages.length) await new Promise((resolve) => setTimeout(resolve, 5));
    }

    async mailSettled() {
        await this.mailing;
    }

    async report(window: ReportWindow) {
        return readReport(this.ctx.storage.sql, window, new Date(window.to).toISOString());
    }

    async recreate() {
        this.ctx.abort();
    }
}

export class LiveCoordinator extends MailCoordinator {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.github = {
            ...this.github,
            findUser: async (login) => ({ githubId: `${login}-id`, login, image: '' }),
            deleteRunner: async () => 'deleted',
            webhookDeliveries: async () => ({ deliveries: [] }),
            queuedJobs: async () => [],
            runnerReleases: async () => [],
            productRelease: async () => null,
        };
    }

    async cookie(id: string) {
        return (await serializeSignedCookie(sessionCookie, `token-${id}`, this.authSecret(), { secure: true, path: '/' })).split(';')[0];
    }
}

function fakeContainer(ctx: DurableObjectState) {
    const starts: ContainerStartupOptions[] = [];
    const exit = Promise.withResolvers<void>();
    let jitConfig: unknown;
    const intercepts = new Map<string, Fetcher>();
    const container = {
        running: false,
        images: { base: 'test-image' },
        start: (options: ContainerStartupOptions) => {
            starts.push(options);
            jitConfig = options.env?.ACTIONS_RUNNER_INPUT_JITCONFIG;
            if (!ctx.storage.kv.get('launch')) throw new Error('Started before recording the launch');
            if (jitConfig === 'test-start-failure') throw new Error('Sensitive start error fixture');
            container.running = true;
        },
        setInactivityTimeout: async (durationMs: number) => {
            if (durationMs > 6 * 60 * 60 * 1000) throw new Error('Inactivity timeout above the platform maximum');
            if (jitConfig === 'test-late-rejection') throw new Error('Inactivity timeout fixture failure');
        },
        interceptOutboundHttp: async (address: string, binding: Fetcher) => {
            intercepts.set(address, binding);
        },
        monitor: () => {
            if (jitConfig === 'test-early-exit') {
                container.running = false;
                return new Promise<void>(() => {});
            }
            if (jitConfig === 'test-exit') {
                container.running = false;
                exit.resolve();
            }
            if (jitConfig === 'test-quota-refusal') {
                container.running = false;
                return Promise.reject(new Error('SURPASSED_TOTAL_LIMITS fixture'));
            }
            if (jitConfig === 'test-monitor-error') {
                container.running = false;
                exit.reject(new Error('Sensitive monitor error fixture'));
            }
            return exit.promise;
        },
        inspect: async () => (container.running ? { image: 'test-image', labels: { internal: 'test-only' } } : null),
        destroy: async () => {
            container.running = false;
            exit.resolve();
        },
    };
    Object.defineProperty(ctx, 'container', { value: container });
    return { starts, intercepts };
}

export class TestContainer extends Runner {
    protected started: ContainerStartupOptions[];

    constructor(ctx: DurableObjectState, env: Env) {
        const { starts, intercepts } = fakeContainer(ctx);
        super(ctx, env);
        this.started = starts;
        this.intercepts = intercepts;
    }

    protected intercepts: Map<string, Fetcher>;

    async post(log: string, method = 'POST', headers: Record<string, string> = {}) {
        const body = method === 'POST' ? log : undefined;
        return (await this.intercepts.get('192.0.2.1')!.fetch('http://192.0.2.1/', { method, body, headers })).status;
    }

    async skipReportWindow() {
        this.reportedAt = 0;
    }

    async starts() {
        return this.started;
    }

    protected probeFails = false;
    protected holdingProbe?: PromiseWithResolvers<void>;

    async holdProbe() {
        this.holdingProbe = Promise.withResolvers();
    }

    async releaseProbe() {
        this.holdingProbe!.resolve();
        this.holdingProbe = undefined;
    }

    protected holdingStop?: PromiseWithResolvers<void>;

    async holdStop() {
        this.holdingStop = Promise.withResolvers();
    }

    async releaseStop() {
        this.holdingStop!.resolve();
        this.holdingStop = undefined;
    }

    async stop(stopBy?: number) {
        if (this.holdingStop) await this.holdingStop.promise;
        await super.stop(stopBy);
    }

    async exit() {
        await this.ctx.container!.destroy();
    }

    async failProbe() {
        this.probeFails = true;
    }

    async isRunning() {
        if (this.probeFails) throw new Error('Probe fixture failure');
        if (this.holdingProbe) await this.holdingProbe.promise;
        return super.isRunning();
    }

    async stored() {
        return { keys: [...this.ctx.storage.kv.list()].map(([key]) => key), alarm: await this.ctx.storage.getAlarm() };
    }

    async recreate() {
        this.ctx.abort();
    }
}

export default {
    fetch: (request: Request, env: Env) => route(request, env, () => new Response('fallback', { status: 404 })),
};
