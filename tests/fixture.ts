import { Runner } from '../app/server/container';
import { Coordinator, type QueuedJobs } from '../app/server/coordinator';
import { LaunchesRepository, type NewLaunch } from '../app/server/launches';
import type { GitHubClient, JitRequest } from '../app/server/github';
import { route } from '../app/server/route';
import type { Env } from '../app/server/env';
import { installationId, repository, webhookSecret } from './payloads';

export { Coordinator };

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

    async authBuilt() {
        return this.authInstance !== undefined;
    }

    async admitInTransaction(launches: NewLaunch[], limit: number, fail: boolean) {
        const repository = new LaunchesRepository(this.db);
        const outcome = await Promise.resolve()
            .then(() =>
                this.ctx.storage.transactionSync(() => {
                    const admitted = launches.map((launch) => repository.admit(launch, limit));
                    if (fail) throw new Error('Rollback fixture');
                    return admitted;
                })
            )
            .catch((error: Error) => error.message);
        return { outcome, names: repository.names() };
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
            "INSERT INTO app (id, app_id, slug, owner, client_id, private_key, webhook_secret, installation_id) VALUES (1, 1, 'runner-test', 'DefectiveCode', 'client', 'key', ?, ?)",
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
    protected removals?: string[];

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
