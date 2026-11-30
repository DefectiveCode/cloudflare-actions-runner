import { DurableObject } from 'cloudflare:workers';
import { installation } from './coordinator';
import type { Env } from './runner';

type Launch = { lifetimeMs: number };

export abstract class RunnerObject extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        const container = ctx.container;
        if (!container?.running) return;

        void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(ctx.storage.kv.get<Launch>('launch')!.lifetimeMs));
        ctx.waitUntil(this.observeExit(container));
    }

    protected abstract exited(container: Container, outcome: 'exit-observed' | 'monitor-error'): Promise<void>;

    protected async startOnce<T extends Launch>(jitConfig: string, launch: T, deadline?: number) {
        const storage = this.ctx.storage;
        const claimed = await storage.transaction(async (txn) => {
            if (await txn.get('launch')) return false;
            await txn.put('launch', launch);
            if (deadline) await txn.setAlarm(deadline);
            return true;
        });
        if (!claimed) return;
        await storage.sync();
        if (storage.kv.get('stopped') || (deadline && Date.now() >= deadline)) return;

        const container = this.ctx.container!;
        await this.boot(container, jitConfig);
        this.ctx.waitUntil(this.observeExit(container));
        await container.setInactivityTimeout(launch.lifetimeMs);
    }

    protected async boot(container: Container, jitConfig: string) {
        container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: jitConfig }, enableInternet: true });
    }

    protected async observeExit(container: Container) {
        const outcome = await container.monitor().then(
            () => 'exit-observed' as const,
            () => 'monitor-error' as const
        );
        await this.exited(container, outcome);
    }

    protected async persistAndDestroy(key: string, value: unknown) {
        const storage = this.ctx.storage;
        storage.kv.put(key, value);
        await storage.sync();
        const container = this.ctx.container!;
        if (container.running) await container.destroy();
    }
}

export class RunnerContainer extends RunnerObject {
    async start(jitConfig: string, lifetimeMs: number, stopBy?: number) {
        await this.startOnce(jitConfig, { lifetimeMs }, stopBy);
    }

    async alarm() {
        await this.stop();
    }

    async isRunning() {
        return this.ctx.container!.running;
    }

    async stop() {
        await this.persistAndDestroy('stopped', true);
    }

    protected async exited(container: Container) {
        if (!container.running) await installation(this.env).exited(this.ctx.id.name!);
    }
}
