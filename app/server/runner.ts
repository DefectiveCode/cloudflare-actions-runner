import { DurableObject } from 'cloudflare:workers';
import type { RunnerContainer } from './container';
import type { Coordinator } from './coordinator';

export interface Env {
    RUNNER_PROOF: DurableObjectNamespace<RunnerProof>;
    COORDINATOR: DurableObjectNamespace<Coordinator>;
    RUNNER: DurableObjectNamespace<RunnerContainer>;
    CF_VERSION_METADATA: WorkerVersionMetadata;
    RESET_OWNER?: string;
    WEBHOOK_SECRET?: string;
    STATUS_TOKEN?: string;
    EXPECTED_JOB_ID?: string;
    JIT_CONFIG?: string;
}

interface Launch {
    jobId: string;
    startedAt: number;
}

const lifetimeMs = 10 * 60 * 1000;

export class RunnerProof extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        const container = ctx.container;
        if (!container?.running) return;

        ctx.waitUntil(this.observeExit(container));
        void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(lifetimeMs));
    }

    async start(jobId: string) {
        if (!this.env.JIT_CONFIG || this.env.EXPECTED_JOB_ID !== jobId) return;

        const startedAt = Date.now();
        const deadline = startedAt + lifetimeMs;
        const storage = this.ctx.storage;
        const claimed = await storage.transaction(async (txn) => {
            if (await txn.get('launch')) return false;
            await txn.put('launch', { jobId, startedAt } satisfies Launch);
            await txn.setAlarm(deadline);
            return true;
        });
        if (!claimed) return;
        await storage.sync();
        if (Date.now() >= deadline) return;

        const container = this.ctx.container!;
        try {
            container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: this.env.JIT_CONFIG }, enableInternet: true });
        } catch {
            storage.kv.put('lifecycle', 'start-error');
            await storage.sync();
            throw new Error('Runner container start rejected');
        }
        storage.kv.put('lifecycle', 'start-accepted');
        this.ctx.waitUntil(this.observeExit(container));
        await container.setInactivityTimeout(lifetimeMs);
    }

    protected async observeExit(container: Container) {
        const outcome = await container.monitor().then(
            () => 'exit-observed',
            () => 'monitor-error'
        );
        const kv = this.ctx.storage.kv;
        const lifecycle = kv.get<string>('lifecycle');
        if (lifecycle !== 'alarm-stopping' && lifecycle !== 'alarm-destroyed') kv.put('lifecycle', outcome);
    }

    async status() {
        const info = await this.ctx.container!.inspect();
        const kv = this.ctx.storage.kv;
        const launch = kv.get<Launch>('launch');
        const expected = this.env.EXPECTED_JOB_ID;
        return {
            stagedJobId: this.env.JIT_CONFIG && expected && /^[1-9]\d{0,19}$/.test(expected) ? expected : null,
            jobId: launch?.jobId ?? null,
            startedAt: launch?.startedAt ?? null,
            state: info === null ? 'stopped' : 'running',
            lifecycle: kv.get<string>('lifecycle') ?? (launch ? 'claimed' : null),
        };
    }

    async alarm() {
        const container = this.ctx.container!;
        const storage = this.ctx.storage;
        if (!container.running && storage.kv.get('lifecycle') !== 'alarm-stopping') return;
        storage.kv.put('lifecycle', 'alarm-stopping');
        await storage.sync();
        await container.destroy();
        storage.kv.put('lifecycle', 'alarm-destroyed');
    }
}
