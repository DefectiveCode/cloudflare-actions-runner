import { parse } from 'cookie-es';
import { appInstallUrl, installedPath, manifestCallbackPath, webhookPath } from '../lib/github-app';
import { livePath, sessionCookie } from '../lib/session';
import { installation } from './coordinator';
import type { Env } from './env';
import { webhook } from './webhook';

function live(request: Request, env: Env) {
    if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
    return installation(env).fetch(request);
}

const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location } });

async function github(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const coordinator = installation(env);
    const token = parse(request.headers.get('Cookie') ?? '')[sessionCookie];
    if (!token || !(await coordinator.session(token))) return redirect('/sign-in');

    if (pathname === installedPath) {
        await coordinator.connectInstallation(Number(searchParams.get('installation_id')));
        return redirect('/setup');
    }
    const slug = await coordinator.registerApp(token, searchParams.get('code') ?? '', searchParams.get('state') ?? '');
    if (!slug) return new Response('This GitHub setup link was already used or has expired. Start again from the setup guide.', { status: 403 });
    return redirect(appInstallUrl(slug));
}

export function route(request: Request, env: Env, fallback: (request: Request) => Response | Promise<Response>) {
    const { pathname } = new URL(request.url);
    if (pathname === webhookPath && request.method === 'POST') return webhook(request, env);
    if ((pathname === manifestCallbackPath || pathname === installedPath) && request.method === 'GET') return github(request, env);
    if (pathname === livePath && request.headers.get('Upgrade') === 'websocket') return live(request, env);
    return fallback(request);
}
