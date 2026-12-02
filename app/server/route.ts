import { redirect } from '@tanstack/react-router';
import { parse } from 'cookie-es';
import { installedPath, manifestCallbackPath, webhookPath } from '../lib/github-app';
import { artifactPattern } from '../lib/graph';
import { livePath, sessionCookie } from '../lib/session';
import { accessRefusal } from './access';
import { artifactLocation } from './actions';
import { installation } from './coordinator';
import type { Env } from './env';
import { connectGitHub } from './github';
import { webhook } from './webhook';

function live(request: Request, env: Env) {
    if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
    return installation(env).fetch(request);
}

const seeOther = (href: string) => redirect({ href, statusCode: 303 });

const refuse = (message: string, status: number) => new Response(message, { status });

async function ownerToken(request: Request, env: Env) {
    const token = parse(request.headers.get('Cookie') ?? '')[sessionCookie];
    return token && (await installation(env).session(token)) ? token : undefined;
}

async function artifact(request: Request, env: Env, [, repoId, artifactId]: RegExpMatchArray) {
    if (!(await ownerToken(request, env))) return seeOther('/sign-in');
    const source = await installation(env).repositorySource(Number(repoId));
    const location = source && (await artifactLocation(await connectGitHub(source.credentials).octokit(), source.repository, Number(artifactId)));
    if (!location) return refuse('That artifact is not available. It may have expired.', 404);
    return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

async function github(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const coordinator = installation(env);
    const token = await ownerToken(request, env);
    if (!token) return seeOther('/sign-in');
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
    if (pathname === livePath && request.headers.get('Upgrade') === 'websocket') return live(request, env);
    const download = request.method === 'GET' && pathname.match(artifactPattern);
    if (download) return artifact(request, env, download);
    return fallback(request);
}
