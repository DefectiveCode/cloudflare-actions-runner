import { DurableObject } from 'cloudflare:workers';

export class Probe extends DurableObject {
    order: string[] = [];
    field = (this.order.push('field'), 1);
    constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
        super(ctx, env);
        this.order.push('constructor');
        ctx.blockConcurrencyWhile(async () => {
            this.order.push('callback');
        });
        this.order.push('after-call');
    }
    async seen() {
        return this.order;
    }
}
export default { fetch: () => new Response() };
