import { redirect } from '@tanstack/react-router';
import { parse } from 'cookie-es';
import { installedPath, manifestCallbackPath, webhookPath } from '../lib/github-app';
import { livePath, sessionCookie } from '../lib/session';
import { accessRefusal } from './access';
import { installation } from './coordinator';
import type { Env } from './env';
import { webhook } from './webhook';

function live(request: Request, env: Env) {
    if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
    return installation(env).fetch(request);
}

const seeOther = (href: string) => redirect({ href, statusCode: 303 });

const refuse = (message: string, status: number) => new Response(message, { status });

async function github(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const coordinator = installation(env);
    const token = parse(request.headers.get('Cookie') ?? '')[sessionCookie];
    if (!token || !(await coordinator.session(token))) return seeOther('/sign-in');
    const state = searchParams.get('state') ?? '';
    const expired = () => refuse('This GitHub setup link was already used or has expired. Start again from the setup guide.', 403);

    if (pathname === installedPath) {
        const installed = await coordinator.installApp(token, Number(searchParams.get('installation_id')), state);
        return installed ? seeOther('/setup') : expired();
    }
    const registered = await coordinator.registerApp(token, searchParams.get('code') ?? '', state);
    if (!registered) return expired();
    if (!registered.stored) {
        return refuse(`A GitHub App is already connected to this installation. GitHub also created "${registered.slug}"; delete it on GitHub.`, 409);
    }
    return seeOther(await coordinator.installationUrl(token));
}

export async function route(request: Request, env: Env, fallback: (request: Request) => Response | Promise<Response>) {
    const { pathname } = new URL(request.url);
    if (pathname === webhookPath && request.method === 'POST') return webhook(request, env);
    const refusal = await accessRefusal(request, env);
    if (refusal) return refuse(refusal, 403);
    if ((pathname === manifestCallbackPath || pathname === installedPath) && request.method === 'GET') return github(request, env);
    if (pathname.startsWith('/api/auth/')) return installation(env).fetch(request);
    if (pathname === livePath && request.headers.get('Upgrade') === 'websocket') return live(request, env);
    return fallback(request);
}
