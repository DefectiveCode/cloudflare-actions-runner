import { redirect } from '@tanstack/react-router';
import { parseCookies } from 'better-auth/cookies';
import { installedPath, manifestCallbackPath, webhookPath } from '../lib/github-app';
import { artifactPattern } from '../lib/graph';
import { authPath, claimCookie, livePath, signInPath } from '../lib/session';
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

const member = (request: Request, env: Env) => installation(env).member(request.headers.get('Cookie') ?? '', new URL(request.url).origin);

async function artifact(request: Request, env: Env, [, repoId, artifactId]: RegExpMatchArray) {
    if (!(await member(request, env))) return seeOther(signInPath);
    const source = await installation(env).repositorySource(Number(repoId));
    const location = source && (await artifactLocation(await connectGitHub(source.credentials).octokit(), source.repository, Number(artifactId)));
    if (!location) return refuse('That artifact is not available. It may have expired.', 404);
    return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

async function appCreator(request: Request, env: Env) {
    const signedIn = await member(request, env);
    if (signedIn) return signedIn.role === 'admin' ? { stateOwner: signedIn.sessionId, claiming: false } : 'forbidden';
    const claim = await installation(env).claimant(parseCookies(request.headers.get('Cookie') ?? '').get(claimCookie) ?? '');
    return claim && { stateOwner: claim.id, claiming: true };
}

async function github(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const coordinator = installation(env);
    const creator = await appCreator(request, env);
    if (creator === 'forbidden') return refuse('Only an admin can change the GitHub App.', 403);
    if (!creator || (creator.claiming && pathname === installedPath)) return seeOther(signInPath);
    const { stateOwner, claiming } = creator;
    const state = searchParams.get('state') ?? '';
    const expired = () => refuse('This GitHub setup link was already used or has expired. Start again from the setup guide.', 403);

    if (pathname === installedPath) {
        const installed = await coordinator.installApp(stateOwner, Number(searchParams.get('installation_id')), state);
        return installed ? seeOther('/setup') : expired();
    }
    const registered = await coordinator.registerApp(stateOwner, searchParams.get('code') ?? '', state);
    if (!registered) return expired();
    if (!registered.stored) {
        return refuse(`A GitHub App is already connected to this installation. GitHub also created "${registered.slug}"; delete it on GitHub.`, 409);
    }
    return seeOther(claiming ? signInPath : await coordinator.installationUrl(stateOwner));
}

export async function route(request: Request, env: Env, fallback: (request: Request) => Response | Promise<Response>) {
    const { pathname } = new URL(request.url);
    if (pathname === webhookPath && request.method === 'POST') return webhook(request, env);
    const refusal = await accessRefusal(request, env);
    if (refusal) return refuse(refusal, 403);
    if ((pathname === manifestCallbackPath || pathname === installedPath) && request.method === 'GET') return github(request, env);
    if (pathname.startsWith(`${authPath}/`)) return installation(env).fetch(request);
    if (pathname === livePath && request.headers.get('Upgrade') === 'websocket') return live(request, env);
    const download = request.method === 'GET' && pathname.match(artifactPattern);
    if (download) return artifact(request, env, download);
    return fallback(request);
}
