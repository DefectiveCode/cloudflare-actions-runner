import type { Env } from './runner';
import { status, webhook } from './webhook';

export function route(request: Request, env: Env, fallback: (request: Request) => Response | Promise<Response>) {
    const { pathname } = new URL(request.url);
    if (pathname === '/github/webhook' && request.method === 'POST') return webhook(request, env);
    if (pathname === '/status' && request.method === 'GET') return status(request, env);
    return fallback(request);
}
