import { RunnerContainer } from '../app/server/container';
import { Coordinator, type QueuedJobs } from '../app/server/coordinator';
import type { GitHubClient, JitRequest } from '../app/server/github';
import { route } from '../app/server/route';
import { RunnerProof, type Env } from '../app/server/runner';
import { workflowJob } from './payloads';

export { Coordinator };

export class TestCoordinator extends Coordinator {
    async backfill(queued: QueuedJobs[]) {
        await this.backfillQueued(async () => queued);
    }

    async tick() {
        await this.alarm();
    }

    async armed() {
        return this.ctx.storage.getAlarm();
    }

    async makeTickDue() {
        this.ctx.storage.kv.put('tick_at', 0);
    }
}

export class AdmissionCoordinator extends TestCoordinator {
    protected requested: JitRequest[] = [];
    protected failures = 0;
    protected jitConfig?: string;
    protected deleted: number[] = [];
    protected refusing = false;
    protected jobStatuses = new Map<number, string>();

    protected github: GitHubClient = {
        jitConfig: async (request) => {
            this.requested.push(request);
            if (this.failures > 0) {
                this.failures--;
                throw new Error('JIT refused');
            }
            const runnerId = this.requested.filter(({ repo }) => request.repo === 'renamed' || repo === request.repo).length;
            return { runnerId, encodedJitConfig: this.jitConfig ?? `jit-${request.name}` };
        },
        deleteRunner: async ({ runnerId }) => {
            if (this.refusing) throw new Error('Runner is busy');
            this.deleted.push(runnerId);
        },
        job: async ({ jobId }) => ({ ...workflowJob, id: jobId, status: (this.jobStatuses.get(jobId) ?? 'queued') as 'queued' }),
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

    async deletions() {
        return this.deleted;
    }

    async reportJob(id: number, status: string) {
        this.jobStatuses.set(id, status);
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
        setInactivityTimeout: async () => {},
        monitor: () => {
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

    async exit() {
        await this.ctx.container!.destroy();
    }
}

export class TestRunner extends RunnerProof {
    protected starts: ContainerStartupOptions[];

    constructor(ctx: DurableObjectState, env: Env) {
        const starts = fakeContainer(ctx);
        super(ctx, env);
        this.starts = starts;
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
