import { livePath } from '../lib/session';
import { installation } from './coordinator';
import type { Env } from './runner';
import { status, webhook } from './webhook';

function live(request: Request, env: Env) {
    if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
    return installation(env).fetch(request);
}

export function route(request: Request, env: Env, fallback: (request: Request) => Response | Promise<Response>) {
    const { pathname } = new URL(request.url);
    if (pathname === '/github/webhook' && request.method === 'POST') return webhook(request, env);
    if (pathname === '/status' && request.method === 'GET') return status(request, env);
    if (pathname === livePath && request.headers.get('Upgrade') === 'websocket') return live(request, env);
    return fallback(request);
}
