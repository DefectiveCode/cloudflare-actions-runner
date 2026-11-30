import { RunnerContainer } from '../app/server/container';
import { Coordinator, type QueuedJobs } from '../app/server/coordinator';
import type { GitHubClient, JitRequest } from '../app/server/github';
import { route } from '../app/server/route';
import { RunnerProof, type Env } from '../app/server/runner';
import { repository } from './payloads';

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
            await this.duringDelete?.();
            if (this.holdingDelete) await this.holdingDelete.promise;
            if (this.refusing) throw new Error('Runner is busy');
            if (this.deleted.includes(runnerId)) return 'absent';
            this.deleted.push(runnerId);
            return 'deleted';
        },
        queuedJobs: async () => [],
    };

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
        start: (options: ContainerStartupOptions) => {
            starts.push(options);
            jitConfig = options.env?.ACTIONS_RUNNER_INPUT_JITCONFIG;
            if (!ctx.storage.kv.get('launch')) throw new Error('Started before recording the launch');
            if (jitConfig === 'test-start-failure') throw new Error('Sensitive start error fixture');
            container.running = true;
        },
        setInactivityTimeout: async () => {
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

export class TestContainer extends RunnerContainer {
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

    async stop() {
        if (this.holdingStop) await this.holdingStop.promise;
        await super.stop();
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

    async recreate() {
        this.ctx.abort();
    }
}

export class TestRunner extends RunnerProof {
    protected starts: ContainerStartupOptions[];

    constructor(ctx: DurableObjectState, env: Env) {
        const starts = fakeContainer(ctx);
        super(ctx, env);
        this.starts = starts;
    }

    protected async boot(container: Container, jitConfig: string) {
        if (jitConfig === 'test-early-exit') await this.exited(container, 'exit-observed');
        await super.boot(container, jitConfig);
    }

    async evidence() {
        return { starts: this.starts, deadline: await this.ctx.storage.getAlarm() };
    }

    async expire() {
        await this.alarm();
    }
}

export default {
    async fetch(request: Request, env: Env & { TEST_RUNNER: DurableObjectNamespace<TestRunner> }) {
        const path = new URL(request.url).pathname;
        if (path === '/test/evidence') return Response.json(await env.TEST_RUNNER.getByName('proof').evidence());
        if (path === '/test/expire') {
            await env.TEST_RUNNER.getByName('proof').expire();
            return new Response(null, { status: 204 });
        }
        return route(request, env, () => new Response('fallback', { status: 404 }));
    },
};
