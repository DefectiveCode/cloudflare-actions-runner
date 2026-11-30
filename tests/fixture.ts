import { RunnerContainer } from '../app/server/container';
import { Coordinator, type QueuedJobs } from '../app/server/coordinator';
import type { GitHubClient, JitRequest } from '../app/server/github';
import { route } from '../app/server/route';
import { RunnerProof, type Env } from '../app/server/runner';

export { Coordinator };

export class TestCoordinator extends Coordinator {
    async backfill(queued: QueuedJobs[]) {
        await this.backfillQueued(async () => queued);
    }
}

export class AdmissionCoordinator extends Coordinator {
    protected requested: JitRequest[] = [];
    protected failures = 0;

    protected github: GitHubClient = {
        jitConfig: async (request) => {
            this.requested.push(request);
            if (this.failures > 0) {
                this.failures--;
                throw new Error('JIT refused');
            }
            const runnerId = this.requested.filter(({ repo }) => repo === request.repo).length;
            return { runnerId, encodedJitConfig: `jit-${request.name}` };
        },
    };

    async failJit(count: number) {
        this.failures = count;
    }

    async requests() {
        return this.requested;
    }
}

export class TestContainer extends RunnerContainer {
    protected started: ContainerStartupOptions[] = [];

    constructor(ctx: DurableObjectState, env: Env) {
        const container = {
            running: false,
            start: (options: ContainerStartupOptions) => {
                this.started.push(options);
            },
            setInactivityTimeout: async () => {},
        };
        Object.defineProperty(ctx, 'container', { value: container });
        super(ctx, env);
    }

    async starts() {
        return this.started;
    }
}

export class TestRunner extends RunnerProof {
    protected starts: ContainerStartupOptions[] = [];

    constructor(ctx: DurableObjectState, env: Env) {
        const exit = Promise.withResolvers<void>();
        const container = {
            running: false,
            start: (options: ContainerStartupOptions) => {
                this.starts.push(options);
                if (!ctx.storage.kv.get('launch')) throw new Error('Started before recording the launch');
                if (env.JIT_CONFIG === 'test-start-failure') throw new Error('Sensitive start error fixture');
                container.running = true;
            },
            setInactivityTimeout: async () => {},
            monitor: () => {
                if (env.JIT_CONFIG === 'test-exit') {
                    container.running = false;
                    exit.resolve();
                }
                if (env.JIT_CONFIG === 'test-monitor-error') {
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
        super(ctx, env);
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
