import { RunnerObject, type RunnerContainer } from './container';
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
    lifetimeMs: number;
}

const lifetimeMs = 10 * 60 * 1000;

export class RunnerProof extends RunnerObject {
    async start(jobId: string) {
        if (!this.env.JIT_CONFIG || this.env.EXPECTED_JOB_ID !== jobId) return;

        const startedAt = Date.now();
        await this.startOnce(this.env.JIT_CONFIG, { jobId, startedAt, lifetimeMs } satisfies Launch, startedAt + lifetimeMs);
    }

    protected async boot(container: Container, jitConfig: string) {
        const storage = this.ctx.storage;
        try {
            await super.boot(container, jitConfig);
        } catch {
            this.transition([undefined], 'start-error');
            await storage.sync();
            throw new Error('Runner container start rejected');
        }
        this.transition([undefined], 'start-accepted');
    }

    protected async exited(_container: Container, outcome: string) {
        this.transition([undefined, 'start-accepted'], outcome);
    }

    protected transition(from: (string | undefined)[], to: string) {
        const kv = this.ctx.storage.kv;
        if (from.includes(kv.get<string>('lifecycle'))) kv.put('lifecycle', to);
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
        await this.persistAndDestroy('lifecycle', 'alarm-stopping');
        this.transition(['alarm-stopping'], 'alarm-destroyed');
    }
}
