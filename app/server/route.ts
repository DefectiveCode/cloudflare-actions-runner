import { redirect } from '@tanstack/react-router';
import { installedPath, manifestCallbackPath, webhookPath } from '../lib/github-app';
import { emailPaths, reportTypes, type LinkPurpose } from '../lib/email';
import { artifactPattern } from '../lib/graph';
import { authPath, livePath, signInPath } from '../lib/session';
import { accessRefusal } from './access';
import { artifactLocation } from './actions';
import { installation } from './coordinator';
import type { Env } from './env';
import { connectGitHub } from './github';
import { webhook } from './webhook';

const sameOrigin = (request: Request) => request.headers.get('Origin') === new URL(request.url).origin;

const fromThisOrigin = (request: Request, env: Env) => (sameOrigin(request) ? installation(env).fetch(request) : new Response(null, { status: 403 }));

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

async function emailPreview(request: Request, env: Env) {
    const { origin, searchParams } = new URL(request.url);
    const viewer = await member(request, env);
    if (!viewer) return seeOther(signInPath);
    if (viewer.role !== 'admin') return refuse('Only an admin can preview emails.', 403);
    const type = reportTypes.find((name) => name === searchParams.get('type'));
    if (!type) return refuse(`Choose a type: ${reportTypes.join(', ')}.`, 404);
    const { renderPreview } = await import('./email-preview');
    const preview = await renderPreview(type, origin);
    const plain = searchParams.get('format') === 'text';
    return new Response(plain ? `Subject: ${preview.subject}\n\n${preview.text}` : preview.html, {
        headers: { 'Content-Type': `text/${plain ? 'plain' : 'html'}; charset=utf-8`, 'Cache-Control': 'no-store' },
    });
}

const linkPurposes: Record<string, LinkPurpose> = { [emailPaths.verify]: 'verify', [emailPaths.unsubscribe]: 'unsubscribe' };

async function emailLink(request: Request, env: Env, purpose: LinkPurpose) {
    const { origin, searchParams } = new URL(request.url);
    const token = searchParams.get('token') ?? '';
    const coordinator = installation(env);
    const perform = () => (purpose === 'verify' ? coordinator.confirmEmail(token) : coordinator.unsubscribeEmail(token));
    const done = request.method === 'POST' && Boolean(await perform());
    const link = request.method === 'GET' ? await coordinator.emailLink(purpose, token) : null;
    const { renderLinkPage } = await import('./email-templates');
    return new Response(await renderLinkPage({ origin, purpose, done, link }), {
        status: done || link ? 200 : 400,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}

const emailLogo = (request: Request, env: Env) => env.ASSETS.fetch(new URL('/defective-code-mark.png', request.url));

async function github(request: Request, env: Env) {
    const { pathname, searchParams } = new URL(request.url);
    const coordinator = installation(env);
    const creator = await coordinator.appCreator(request.headers.get('Cookie') ?? '', new URL(request.url).origin);
    if (creator === 'forbidden') return refuse('Only an admin can change the GitHub App.', 403);
    if (!creator || (creator.claim && pathname === installedPath)) return seeOther(signInPath);
    const { stateOwner, claim } = creator;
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
    const next = claim ? signInPath : await coordinator.installationUrl(stateOwner);
    return next ? seeOther(next) : expired();
}

export async function route(request: Request, env: Env, fallback: (request: Request) => Response | Promise<Response>) {
    const { pathname } = new URL(request.url);
    if (pathname === webhookPath && request.method === 'POST') return webhook(request, env);
    if (pathname === emailPaths.logo && request.method === 'GET') return emailLogo(request, env);
    const purpose = linkPurposes[pathname];
    if (purpose && (request.method === 'GET' || request.method === 'POST')) return emailLink(request, env, purpose);
    const refusal = await accessRefusal(request, env);
    if (refusal) return refuse(refusal, 403);
    if ((pathname === manifestCallbackPath || pathname === installedPath) && request.method === 'GET') return github(request, env);
    if (pathname === emailPaths.preview && request.method === 'GET') return emailPreview(request, env);
    if (pathname.startsWith(`${authPath}/`)) return request.method === 'GET' ? installation(env).fetch(request) : fromThisOrigin(request, env);
    if (pathname === livePath && request.headers.get('Upgrade') === 'websocket') return fromThisOrigin(request, env);
    const download = request.method === 'GET' && pathname.match(artifactPattern);
    if (download) return artifact(request, env, download);
    return fallback(request);
}
