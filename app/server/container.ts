import { DurableObject } from 'cloudflare:workers';
import { installation } from './coordinator';
import type { Env } from './env';

type Launch = { lifetimeMs: number };

export class RunnerContainer extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        const container = ctx.container;
        if (!container?.running) return;

        void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(ctx.storage.kv.get<Launch>('launch')!.lifetimeMs));
        ctx.waitUntil(this.observeExit(container));
    }

    async start(jitConfig: string, lifetimeMs: number, stopBy?: number) {
        const storage = this.ctx.storage;
        const claimed = await storage.transaction(async (txn) => {
            if (await txn.get('launch')) return false;
            await txn.put('launch', { lifetimeMs } satisfies Launch);
            if (stopBy) await txn.setAlarm(stopBy);
            return true;
        });
        if (!claimed) return;
        await storage.sync();
        if (storage.kv.get('stopped') || (stopBy && Date.now() >= stopBy)) return;

        const container = this.ctx.container!;
        container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: jitConfig }, enableInternet: true });
        this.ctx.waitUntil(this.observeExit(container));
        await container.setInactivityTimeout(lifetimeMs);
    }

    async alarm() {
        await this.stop();
    }

    async isRunning() {
        return this.ctx.container!.running;
    }

    async stop() {
        const storage = this.ctx.storage;
        storage.kv.put('stopped', true);
        await storage.sync();
        const container = this.ctx.container!;
        if (container.running) await container.destroy();
    }

    protected async observeExit(container: Container) {
        const exit = () => (container.running ? undefined : installation(this.env).exited(this.ctx.id.name!));
        await container.monitor().then(exit, exit);
    }
}
