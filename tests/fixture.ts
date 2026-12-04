import { Runner } from '../app/server/container';
import { Coordinator, type QueuedJobs } from '../app/server/coordinator';
import type { CheckRequest, GitHubClient, JitRequest } from '../app/server/github';
import { route } from '../app/server/route';
import { readReport } from '../app/server/report';
import type { UpgradeRelease } from '../app/lib/email';
import type { ReportWindow } from '../app/lib/schedule';
import type { Env } from '../app/server/env';
import { installationId, repository, webhookSecret } from './payloads';

export { Coordinator as Controller };

export class TestCoordinator extends Coordinator {
    protected passes = 0;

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
        this.ctx.storage.kv.put('installed_repositories', repositories);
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
    protected jitConfig?: string;
    protected deleted: number[] = [];
    protected refusing = false;
    protected attempted = 0;
    protected duringDelete?: () => Promise<void>;
    protected holdingDelete?: PromiseWithResolvers<void>;
    protected holding?: PromiseWithResolvers<void>;
    protected releaseChecks = 0;
    protected failingReleases = false;
    protected holdingReleases?: PromiseWithResolvers<void>;
    protected removals?: string[];
    protected checkRequests: CheckRequest[] = [];
    protected checkOutcomes: ('refused' | 'error' | 'sent')[] = [];
    protected holdingCheck?: PromiseWithResolvers<void>;

    protected github: GitHubClient = {
        connected: true,
        jitConfig: async (request) => {
            this.requested.push(request);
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
        findUser: async () => null,
        runnerReleases: async () => {
            this.releaseChecks++;
            if (this.holdingReleases) await this.holdingReleases.promise;
            if (this.failingReleases) throw new Error('Releases unavailable');
            return [{ version: '999.0.0', publishedAt: new Date().toISOString() }];
        },
        access: async () => ({ checks: [], installationUrl: '' }),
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
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '[_]cf*' AND name NOT GLOB 'sqlite*' AND name <> '__drizzle_migrations'"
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

type Delivery = 'sent' | 'refused' | 'hung';

class Outbox {
    messages: EmailMessageBuilder[] = [];
    next: Delivery[] = [];

    async send(message: EmailMessageBuilder) {
        const delivery = this.next.shift() ?? 'sent';
        if (delivery === 'refused') throw Object.assign(new Error('Quota reached'), { code: 'E_DAILY_LIMIT_EXCEEDED' });
        this.messages.push(message);
        if (delivery === 'hung') await new Promise(() => {});
        return { messageId: crypto.randomUUID() };
    }
}

export class MailCoordinator extends TestCoordinator {
    protected outbox: Outbox;
    protected release: UpgradeRelease | null = null;

    constructor(ctx: DurableObjectState, env: Env) {
        const outbox = new Outbox();
        super(ctx, { ...env, EMAIL: outbox as unknown as SendEmail });
        this.outbox = outbox;
    }

    protected async availableUpgrade() {
        return this.release;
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
            sender: () => this.saveEmailSender('session-ada', 'untested@runners.example', 'UTC'),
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

    async enabledSinceForever() {
        const settings = this.ctx.storage.kv.get<object>('email');
        this.ctx.storage.kv.put('email', { ...settings, enabledAt: 1 });
    }

    async deliveries(...next: Delivery[]) {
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

    async offer(release: UpgradeRelease | null) {
        this.release = release;
    }

    async report(window: ReportWindow) {
        return readReport(this.ctx.storage.sql, window, new Date(window.to).toISOString());
    }

    async recreate() {
        this.ctx.abort();
    }
}

function fakeContainer(ctx: DurableObjectState) {
    const starts: ContainerStartupOptions[] = [];
    const exit = Promise.withResolvers<void>();
    let jitConfig: unknown;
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
    return starts;
}

export class TestContainer extends Runner {
    protected started: ContainerStartupOptions[];

    constructor(ctx: DurableObjectState, env: Env) {
        const started = fakeContainer(ctx);
        super(ctx, env);
        this.started = started;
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
