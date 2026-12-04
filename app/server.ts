import handler from '@tanstack/react-start/server-entry';
import { route } from './server/route';
import type { Env } from './server/env';

export { Runner } from './server/container';
export { Coordinator as Controller } from './server/coordinator';
export { RunnerLog } from './server/runner-log';

async function serve(request: Request, env: Env) {
    if (request.method === 'GET' || request.method === 'HEAD') {
        const asset = await env.ASSETS.fetch(request);
        if (asset.status !== 404) return asset;
    }
    return handler.fetch(request);
}

export default {
    fetch: (request: Request, env: Env) => route(request, env, (r) => serve(r, env)),
} satisfies ExportedHandler<Env>;
