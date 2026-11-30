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
    }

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
        await container.setInactivityTimeout(launch.lifetimeMs);
    }

    protected async boot(container: Container, jitConfig: string) {
        container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: jitConfig }, enableInternet: true });
    }
}

export class RunnerContainer extends RunnerObject {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        if (ctx.container?.running) ctx.waitUntil(this.reportExit(ctx.container));
    }

    async start(jitConfig: string, lifetimeMs: number) {
        await this.startOnce(jitConfig, { lifetimeMs });
    }

    async isRunning() {
        return this.ctx.container!.running;
    }

    async stop() {
        this.ctx.storage.kv.put('stopped', true);
        await this.ctx.storage.sync();
        const container = this.ctx.container!;
        if (container.running) await container.destroy();
    }

    protected async boot(container: Container, jitConfig: string) {
        await super.boot(container, jitConfig);
        this.ctx.waitUntil(this.reportExit(container));
    }

    protected async reportExit(container: Container) {
        await container.monitor().catch((error) => console.error('Runner container exited with an error', error));
        if (!container.running) await installation(this.env).exited(this.ctx.id.name!);
    }
}
