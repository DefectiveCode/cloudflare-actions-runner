import { DurableObject } from 'cloudflare:workers';
import type { Env } from './runner';

export class RunnerContainer extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        const container = ctx.container;
        if (!container?.running) return;

        void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(ctx.storage.kv.get<number>('lifetimeMs')!));
    }

    async start(jitConfig: string, lifetimeMs: number) {
        const storage = this.ctx.storage;
        if (storage.kv.get('lifetimeMs')) return;
        storage.kv.put('lifetimeMs', lifetimeMs);
        await storage.sync();

        const container = this.ctx.container!;
        container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: jitConfig }, enableInternet: true });
        await container.setInactivityTimeout(lifetimeMs);
    }
}
