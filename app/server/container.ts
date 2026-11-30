import { DurableObject } from 'cloudflare:workers';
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
        if (deadline && Date.now() >= deadline) return;

        const container = this.ctx.container!;
        await this.boot(container, jitConfig);
        await container.setInactivityTimeout(launch.lifetimeMs);
    }

    protected async boot(container: Container, jitConfig: string) {
        container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: jitConfig }, enableInternet: true });
    }
}

export class RunnerContainer extends RunnerObject {
    async start(jitConfig: string, lifetimeMs: number) {
        await this.startOnce(jitConfig, { lifetimeMs });
    }
}
