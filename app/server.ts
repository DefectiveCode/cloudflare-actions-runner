import handler from '@tanstack/react-start/server-entry';
import type { Env } from './server/runner';
import { status, webhook } from './server/webhook';

export { RunnerProof } from './server/runner';

export default {
    async fetch(request: Request, env: Env) {
        const { pathname } = new URL(request.url);
        if (pathname === '/github/webhook' && request.method === 'POST') return webhook(request, env);
        if (pathname === '/status' && request.method === 'GET') return status(request, env);
        return handler.fetch(request);
    },
} satisfies ExportedHandler<Env>;
