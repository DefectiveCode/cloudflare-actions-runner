import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createHash } from 'node:crypto';
import { releaseLimits } from '../app/lib/limits';
import { createLiveRefresh } from '../app/lib/live/client';
import { liveKeys } from '../app/lib/live/keys';
import { livePolicy } from '../app/lib/live/policy';
import { decodeInvalidation, sessionEnded, signedOutMessage, type Invalidation } from '../app/lib/live/protocol';
import { sessionCookie } from '../app/lib/session';
import { auth, authorize, buildApp, call as invoke, claim, deploy, redeem, startManifest, stateIn, visit as open } from './app';
import { fakeGitHub, replacementSecret, storedSecret } from './github-api';
import { repository, webhookSecret, workflowJob } from './payloads';
import { coordinator, deliver, listenLive, storage, upgradeLive } from './runtime';

let runtime: Miniflare;
let origin: URL;
let cookie: string;

const signIn = async (base: URL) => (await authorize(base, 'owner')).cookie!;

const call = (name: string, method: 'GET' | 'POST', headers: Record<string, string>, data?: unknown, base = origin) =>
    invoke(base, name, method, headers, data);

beforeAll(async () => {
    await buildApp();
    runtime = deploy();
    origin = await runtime.ready;
    cookie = (await claim(runtime)).cookie;
}, 180_000);
afterAll(() => runtime.dispose());

test('claiming sets host-only claim and session cookies', async () => {
    const fresh = deploy();
    const base = await fresh.ready;
    const { code } = await (await coordinator(fresh)).issueSetupCode();
    const { response } = await redeem(base, code!);
    const claimSet = response.headers.get('Set-Cookie')!;
    expect(claimSet).toStartWith('__Host-runner_claim=');
    for (const attribute of ['Expires=', 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) expect(claimSet).toContain(attribute);
    await fresh.dispose();

    const second = deploy();
    const { cookie: session, base: origin } = await claim(second);
    expect(session).toStartWith(`${sessionCookie}=`);
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: session } })).status).toBe(200);
    await second.dispose();
});

test('a requested setup code is logged and leaves earlier codes usable', async () => {
    const logged = Promise.withResolvers<string>();
    const fresh = deploy({
        handleStructuredLogs: ({ message }: { message: string }) => {
            const code = message.match(/Setup code: (\S+)/)?.[1];
            if (code) logged.resolve(code);
        },
    });
    const base = await fresh.ready;
    const owner = await coordinator(fresh);
    const { code: earlier } = await owner.issueSetupCode();
    expect((await call('requestSetupCode', 'POST', {}, undefined, base)).status).toBe(200);
    expect(await logged.promise).not.toBe(earlier);
    expect((await redeem(base, earlier!)).response.status).toBe(200);
    await fresh.dispose();
});

test('signed-out pages and server functions are sent to sign-in', async () => {
    for (const path of ['/', '/setup', '/health', '/builder', '/team', '/uninstall', '/settings']) {
        const response = await fetch(new URL(path, origin), { redirect: 'manual', headers: { Cookie: `${sessionCookie}=forged` } });
        const back = path === '/' ? '' : `?redirect=${encodeURIComponent(path)}`;
        expect([path, response.status, response.headers.get('Location')]).toEqual([path, 307, `/sign-in${back}`]);
    }
    expect(await (await call('verifyMember', 'GET', {})).text()).toContain('/sign-in');
    expect(await (await call('getAppAccess', 'GET', {})).text()).toContain('/sign-in');
    await (await coordinator(runtime)).recordJob('read', repository, workflowJob as never);
    const completed = { ...workflowJob, status: 'completed', conclusion: 'success', completed_at: '2026-11-30T03:57:53Z' };
    await (await coordinator(runtime)).recordJob('read-completed', repository, completed as never);
    for (const [name, data] of [
        ['getSnapshot', { days: 30 }],
        ['search', { query: workflowJob.head_branch }],
        ['getHistory', { days: 30, view: 'jobs' }],
    ] as const) {
        const refused = await (await call(name, 'GET', {}, data)).text();
        expect(refused).toContain('/sign-in');
        expect(refused).not.toContain(repository.full_name);
        const allowed = await (await call(name, 'GET', { Cookie: cookie }, data)).text();
        expect(allowed).toContain(repository.full_name);
    }
    expect(await (await call('getSnapshot', 'GET', { Cookie: cookie }, { days: 2 })).text()).toContain('invalid_value');
    expect(await (await call('search', 'GET', { Cookie: cookie }, { query: 'a'.repeat(101) })).text()).toContain('too_big');
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: cookie } })).status).toBe(200);
});

test('unknown or malformed search params fall back to defaults instead of the error page', async () => {
    for (const path of [
        '/?view=job',
        '/?page=abc&show=nope&group=pr&outcome=Failed&pr=x&repo=5&branch=true&other=1',
        '/runs/1/2?job=abc',
        '/runs/1/2?node=%7B%22a%22%3A1%7D&job=%5B1%2C2%5D',
        '/health?view=job',
        '/builder?size=huge',
        '/setup?step=9',
    ]) {
        const response = await fetch(new URL(path, origin), { headers: { Cookie: cookie } });
        const body = await response.text();
        expect([path, response.status, body.includes('Something went wrong')]).toEqual([path, 200, false]);
    }
});

test('the owner saves any limits at or above the minimums', async () => {
    const stored = async () => (await coordinator(runtime)).settings();
    expect(await stored()).toEqual(releaseLimits);
    expect(await (await call('saveLimits', 'POST', {}, { ...releaseLimits, concurrent: 3 })).text()).toContain('/sign-in');
    for (const invalid of [
        { concurrent: 0 },
        { concurrent: 1.5 },
        { unclaimed: 0 },
        { lifetime: 0 },
        { retries: -1 },
        { unclaimed: 11, lifetime: 10 },
        { retries: null },
        { retries: '' },
        { retries: ' ' },
    ]) {
        const response = await call('saveLimits', 'POST', { Cookie: cookie }, { ...releaseLimits, ...invalid });
        expect([invalid, /too_small|invalid_type|invalid_union|must not exceed/.test(await response.text())]).toEqual([invalid, true]);
    }
    const rpc = (await coordinator(runtime)).saveSettings({ ...releaseLimits, retries: null as never });
    expect(
        await rpc.then(
            () => 'saved',
            () => 'refused'
        )
    ).toBe('refused');
    expect(await stored()).toEqual(releaseLimits);

    const large = { concurrent: 20_000, unclaimed: 10_000, lifetime: 20_000, retries: 500, forks: false, spendingCap: null };
    expect((await call('saveLimits', 'POST', { Cookie: cookie }, large)).status).toBe(200);
    expect(await stored()).toEqual(large);

    const saved = { concurrent: 8, unclaimed: 10, lifetime: 10, retries: 0, forks: false, spendingCap: null };
    expect((await call('saveLimits', 'POST', { Cookie: cookie }, saved)).status).toBe(200);
    expect(await stored()).toEqual(saved);
    const dashboard = await (await fetch(new URL('/', origin), { headers: { Cookie: cookie } })).text();
    expect(dashboard).toMatch(/limit (<!-- -->)?8\b/);
});

test('a mutation from a foreign origin is refused and changes nothing', async () => {
    const limits = await (await coordinator(runtime)).settings();
    const foreign = { Cookie: cookie, Origin: 'https://attacker.example' };
    expect((await call('saveLimits', 'POST', foreign, { ...limits, concurrent: 2 })).status).toBe(403);
    expect((await auth(origin, 'sign-out', { cookie, headers: { Origin: 'https://attacker.example' } })).status).toBe(403);
    expect(await (await coordinator(runtime)).settings()).toEqual(limits);
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: cookie } })).status).toBe(200);
    const signedOut = await auth(origin, 'sign-out', { cookie });
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.get('Set-Cookie')).toContain(`${sessionCookie}=;`);
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: cookie } })).status).toBe(307);
});

const changed = [liveKeys.snapshot, liveKeys.search, liveKeys.board, liveKeys.history].map((key) => [...key]);

const written = [...changed, [...liveKeys.runRecordsFor(repository.id, 42)]];

async function connect(runtime: Miniflare, base: URL, headers: Record<string, string>) {
    const messages: unknown[] = [];
    const signals: Invalidation[] = [];
    const signalled = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<number>();
    let arrived = Promise.withResolvers<void>();
    const socket = await listenLive(runtime, base, headers, (data) => {
        const invalidation = decodeInvalidation(data);
        if (invalidation?.keys[0][0] === liveKeys.runSignals[0]) {
            signals.push(invalidation);
            return signalled.resolve();
        }
        messages.push(invalidation ? invalidation.keys : data);
        arrived.resolve();
    });
    socket.addEventListener('close', ({ code }) => closed.resolve(code));
    const next = async () => {
        await arrived.promise;
        arrived = Promise.withResolvers();
    };
    return { socket, messages, signals, signalled: signalled.promise, next, closed: closed.promise };
}

async function twoSessions() {
    const fresh = deploy();
    const base = await fresh.ready;
    const { owner, cookie: token } = await claim(fresh);
    const other = await signIn(base);
    await Bun.sleep(300);
    const session = (value: string) => ({ Cookie: value, Origin: base.origin });
    return { fresh, base, owner, token, other, session };
}

test.concurrent(
    'the live socket needs a session and the same origin, hears job writes and closes on sign-out',
    async () => {
        const { fresh, base, owner, token, other, session } = await twoSessions();
        const status = async (headers: Record<string, string>) => (await upgradeLive(fresh, base, headers)).status;
        expect(await status({ Origin: base.origin })).toBe(401);
        expect(await status(session('forged'))).toBe(401);
        expect(await status({ ...session(token), Origin: 'https://attacker.example' })).toBe(403);
        expect(await status({ Cookie: session(token).Cookie })).toBe(403);

        const leaving = await connect(fresh, base, session(token));
        const staying = await connect(fresh, base, session(other));
        await owner.recordJob('live', repository, workflowJob as never);
        await Promise.all([leaving.next(), staying.next()]);
        expect(leaving.messages).toEqual([written]);

        expect((await auth(base, 'sign-out', { cookie: token })).status).toBe(200);
        await leaving.next();
        await owner.recordJob('after-sign-out', repository, { ...workflowJob, id: 25 } as never);
        await staying.next();
        expect(staying.messages).toEqual([written, written]);
        expect(await leaving.closed).toBe(sessionEnded);
        expect(leaving.messages).toEqual([written, signedOutMessage]);
        staying.socket.close();
        await fresh.dispose();
    },
    60_000
);

test.concurrent(
    'a burst of writes is one message, and an expired session is only told it signed out',
    async () => {
        const { fresh, base, owner, token, other, session } = await twoSessions();
        const expiring = await connect(fresh, base, session(token));
        const staying = await connect(fresh, base, session(other));
        const sessionToken = decodeURIComponent(token.split('=')[1]).split('.')[0];
        await (await storage(fresh)).exec('UPDATE session SET expires_at = 1 WHERE token = ?', sessionToken);
        await Promise.all([24, 25, 26].map((id) => owner.recordJob(`burst-${id}`, repository, { ...workflowJob, id } as never)));
        await staying.next();
        expect(await expiring.closed).toBe(sessionEnded);
        expect(expiring.messages).toEqual([signedOutMessage]);
        await staying.signalled;
        await Bun.sleep(300);
        expect(staying.messages).toEqual([written]);
        expect(staying.signals).toHaveLength(1);
        staying.socket.close();
        await fresh.dispose();
    },
    60_000
);

test.concurrent(
    'a job on someone else’s runner signals its run to open pages without being stored',
    async () => {
        const { fresh, base, owner, token, session } = await twoSessions();
        const page = await connect(fresh, base, session(token));
        await owner.recordJob('hosted', repository, { ...workflowJob, id: 31, run_id: 77, labels: ['ubuntu-latest'] } as never);
        await page.signalled;
        expect(page.signals.map(({ keys }) => keys)).toEqual([[[...liveKeys.runSignal(repository.id, 77)]]]);
        expect(page.messages).toEqual([]);
        const sql = await storage(fresh);
        expect(await sql.exec('SELECT job_id FROM jobs')).toEqual([]);
        expect(await sql.exec('SELECT id FROM deliveries')).toEqual([]);
        page.socket.close();
        await fresh.dispose();
    },
    60_000
);

test.concurrent(
    'a burst of job events for one run refetches its graph once, and events for other runs never do',
    async () => {
        const { fresh, base, owner, token, session } = await twoSessions();
        const page = await connect(fresh, base, session(token));
        const client = new QueryClient();
        let fetches = 0;
        const live = createLiveRefresh(client, { invalidate: async () => {} }, livePolicy);
        new QueryObserver(client, { queryKey: [...liveKeys.runGraph, repository.id, 77], queryFn: async () => ++fetches }).subscribe(() => {});
        await Bun.sleep(5);
        const events = async (first: number, runId: number) => {
            for (let id = first; id < first + 6; id++) {
                await owner.recordJob(`event-${id}`, repository, { ...workflowJob, id, run_id: runId, labels: ['ubuntu-latest'] } as never);
                await Bun.sleep(60);
            }
            await Bun.sleep(1300);
            const received = page.signals.splice(0);
            await Promise.all(received.map((signal) => live.message(JSON.stringify(signal))));
            await Bun.sleep(20);
            return received.length;
        };
        fetches = 0;
        expect(await events(100, 77)).toBe(1);
        expect(fetches).toBe(1);
        expect(await events(200, 78)).toBe(1);
        expect(fetches).toBe(1);
        client.clear();
        page.socket.close();
        await fresh.dispose();
    },
    60_000
);

async function githubSetup() {
    const github = fakeGitHub();
    const fresh = deploy({ outboundService: (request: Request) => github.handle(request) });
    const base = await fresh.ready;
    const { cookie: token } = await claim(fresh);
    const owner = await coordinator(fresh);
    const sql = await storage(fresh);
    await sql.exec('DELETE FROM app');
    github.calls.length = 0;
    const signedIn = { Cookie: token };
    const app = { organization: 'DefectiveCode', name: 'runner-defectivecode' };
    const server = async (name: string, method: 'GET' | 'POST' = 'POST', data?: unknown) => (await call(name, method, signedIn, data, base)).text();
    const registerState = async () => {
        const text = await startManifest(base, token);
        expect(text).toContain('https://github.com/organizations/DefectiveCode/settings/apps/new?state=');
        expect(text).toContain(`${base.origin}/github/created`);
        expect(text).toContain(`${base.origin}/api/auth/callback/github`);
        return stateIn(text);
    };
    const installState = async () => {
        const text = await server('startInstallation');
        expect(text).toContain('/installations/new?state=');
        return stateIn(text);
    };
    const visit = (path: string, cookie: string | undefined = token) => open(base, path, cookie);
    const created = (state: string, code = 'good-code') => `/github/created?code=${code}&state=${state}`;
    const installed = (state: string, id = 99) => `/github/installed?installation_id=${id}&setup_action=install&state=${state}`;
    const snapshot = () => server('getSnapshot', 'GET', { days: 7 });
    const send = async (event: string, payload: object, secret = storedSecret) =>
        (await deliver(base, event, crypto.randomUUID(), payload, { secret })).status;
    const ping = (secret: string) => send('ping', {}, secret);
    const installationId = async () => (await sql.exec('SELECT installation_id FROM app'))[0]?.installation_id;
    const register = async () => {
        const [status, location] = await visit(created(await registerState()));
        expect([status, location?.split('?')[0]]).toEqual([303, 'https://github.com/apps/runner-test/installations/new']);
        return stateIn(location!);
    };
    return {
        github,
        fresh,
        base,
        owner,
        sql,
        signedIn,
        app,
        server,
        registerState,
        installState,
        visit,
        created,
        installed,
        snapshot,
        send,
        ping,
        installationId,
        register,
    };
}

test('the app is registered once with a single-use state, and only its stored secret verifies webhooks', async () => {
    const { github, fresh, base, sql, app, registerState, visit, created, snapshot, ping, signedIn } = await githubSetup();
    expect(await ping(webhookSecret)).toBe(401);
    expect(await (await call('startManifest', 'POST', {}, app, base)).text()).toContain('/sign-in');
    expect(await (await call('startManifest', 'POST', signedIn, { ...app, organization: 'a/../b' }, base)).text()).toContain('invalid_format');

    const other = await signIn(base);
    github.calls.length = 0;
    const state = await registerState();
    const second = await registerState();
    expect((await visit(created(state), '')).slice(0, 2)).toEqual([303, '/sign-in']);
    expect((await visit(created(state), other))[0]).toBe(403);
    expect((await visit(created('forged')))[0]).toBe(403);
    const expired = await registerState();
    await sql.exec('UPDATE github_states SET expires_at = 1 WHERE hash = ?', createHash('sha256').update(expired).digest());
    expect((await visit(created(expired)))[0]).toBe(403);
    expect(github.calls).toEqual([]);

    expect((await visit(created(state)))[0]).toBe(303);
    expect((await visit(created(state)))[0]).toBe(403);
    expect(await ping(storedSecret)).toBe(204);
    expect(await ping(webhookSecret)).toBe(401);

    const [status, , message] = await visit(created(second, 'second-code'));
    expect([status, message]).toEqual([409, expect.stringContaining('"runner-second"; delete it on GitHub')]);
    expect(await sql.exec('SELECT slug FROM app')).toEqual([{ slug: 'runner-test' }]);
    expect(await ping(replacementSecret)).toBe(401);
    const registered = await snapshot();
    expect(registered).toContain('registered');
    expect(registered).not.toContain('oauth-client-secret');
    expect(await sql.exec('SELECT client_id, client_secret FROM app')).toEqual([{ client_id: 'client', client_secret: 'oauth-client-secret' }]);
    await fresh.dispose();
}, 60_000);

test('an installation is bound by its own state, and webhooks only act on the stored installation', async () => {
    const { github, fresh, sql, registerState, installState, visit, installed, snapshot, send, installationId, register } = await githubSetup();
    const unused = await registerState();
    const state = await register();
    const installation = (event: string, action: string, id = 99) => send(event, { action, installation: { id } });
    const queued = (id: number, from: number) =>
        send('workflow_job', { action: 'queued', installation: { id: from }, repository, workflow_job: { ...workflowJob, id } });

    expect(await installation('installation', 'created')).toBe(204);
    expect(await installation('installation_repositories', 'added')).toBe(204);
    expect(await queued(1, 99)).toBe(204);
    for (const refused of [installed(''), installed(unused), `/github/installed?installation_id=99`]) expect((await visit(refused))[0]).toBe(403);
    expect((await visit(installed(await installState(), 1)))[0]).toBe(500);
    expect(await installationId()).toBeNull();

    expect((await visit(installed(state))).slice(0, 2)).toEqual([303, '/setup']);
    expect(await installationId()).toBe(99);
    expect((await visit(installed(state, 100)))[0]).toBe(403);
    expect((await visit('/github/installed?installation_id=99&setup_action=update')).slice(0, 2)).toEqual([303, '/setup']);
    const connected = await snapshot();
    expect(connected).toContain(repository.full_name);
    for (const secret of [storedSecret, 'PRIVATE KEY', 'installation-token']) expect(connected).not.toContain(secret);

    github.installed.push({ id: 5, full_name: 'DefectiveCode/second' });
    expect(await installation('installation_repositories', 'added', 100)).toBe(204);
    expect(await snapshot()).not.toContain('DefectiveCode/second');
    expect(await installation('installation_repositories', 'added')).toBe(204);
    expect(await snapshot()).toContain('DefectiveCode/second');

    expect(await queued(2, 100)).toBe(204);
    expect(await queued(3, 99)).toBe(204);
    expect(await sql.exec('SELECT job_id FROM jobs ORDER BY job_id')).toEqual([{ job_id: 3 }]);

    expect(await installation('installation', 'deleted', 100)).toBe(204);
    expect(await installationId()).toBe(99);
    expect(await installation('installation', 'deleted')).toBe(204);
    expect(await installationId()).toBeNull();
    expect(await snapshot()).not.toContain('DefectiveCode/second');
    expect(await installation('installation', 'created')).toBe(204);
    expect(await installationId()).toBeNull();

    const replaced = await installState();
    github.state.beforeRepositories = () => sql.exec('UPDATE app SET app_id = 1000');
    expect((await visit(installed(replaced)))[0]).toBe(403);
    expect(await installationId()).toBeNull();
    await fresh.dispose();
}, 60_000);

test('an app GitHub no longer knows can be created again', async () => {
    const { github, fresh, sql, registerState, visit, created, ping, register, installationId } = await githubSetup();
    expect(await (await coordinator(fresh)).appDeleted()).toBe(false);
    expect(github.calls).toEqual([]);
    await register();
    const stored = await coordinator(fresh);
    expect(await stored.appDeleted()).toBe(false);

    github.state.deleted = true;
    expect(await stored.appDeleted()).toBe(true);
    const [status, location] = await visit(created(await registerState(), 'second-code'));
    expect([status, location?.split('?')[0]]).toEqual([303, 'https://github.com/apps/runner-second/installations/new']);
    expect(await sql.exec('SELECT app_id, slug FROM app')).toEqual([{ app_id: 8, slug: 'runner-second' }]);
    expect(await installationId()).toBeNull();
    expect(await ping(replacementSecret)).toBe(204);
    expect(await ping(storedSecret)).toBe(401);
    await fresh.dispose();
}, 60_000);

test('health checks the installed app against GitHub and links to where it is fixed', async () => {
    const { github, fresh, register, visit, installed, server } = await githubSetup();
    expect(await server('getAppAccess', 'GET')).not.toContain('settings/installations');
    const state = await register();
    await visit(installed(state));
    github.state.requested = { permissions: { contents: 'read' }, events: [] };
    const access = await server('getAppAccess', 'GET');
    for (const part of ['settings/installations/99', 'settings/apps/runner-test/permissions', 'pending', 'missing']) expect(access).toContain(part);
    await fresh.dispose();
});

test('artifacts and job logs are only reached through repositories in our own records', async () => {
    const { fresh, base, register, visit, installed, send, server } = await githubSetup();
    const download = (repo: number, artifact: number, cookie?: string) => visit(`/artifacts/${repo}/${artifact}`, cookie);
    expect((await download(repository.id, 11, '')).slice(0, 2)).toEqual([303, '/sign-in']);
    expect((await download(repository.id, 11))[0]).toBe(404);

    expect((await visit(installed(await register())))[0]).toBe(303);
    expect(await send('workflow_job', { action: 'queued', installation: { id: 99 }, repository, workflow_job: workflowJob })).toBe(204);
    expect((await download(repository.id, 11)).slice(0, 2)).toEqual([302, 'https://artifacts.example/signed']);
    expect((await download(repository.id + 1, 11))[0]).toBe(404);
    expect((await download(repository.id, 12))[0]).toBe(404);
    expect((await download(repository.id, 13))[0]).toBe(404);

    const listed = await server('getRunArtifacts', 'GET', { repoId: repository.id, runId: 7 });
    expect(listed).toContain('build-output');
    expect(await server('getJobLog', 'GET', { repoId: repository.id, jobId: 11 })).toContain('hello from the log');
    expect(await (await call('getJobLog', 'GET', {}, { repoId: repository.id, jobId: 11 }, base)).text()).toContain('/sign-in');
    expect(await server('getJobLog', 'GET', { repoId: repository.id + 1, jobId: 11 })).toContain('is not connected');
    await fresh.dispose();
}, 60_000);

test('static assets are served by the Worker, behind the Access check', async () => {
    expect(JSON.parse(await Bun.file('dist/server/wrangler.json').text()).assets).toEqual({
        binding: 'ASSETS',
        directory: '../client',
        run_worker_first: true,
    });
    const asset = await fetch(new URL('/favicon.ico', origin));
    expect([asset.status, asset.headers.get('Content-Type')]).toEqual([200, 'image/vnd.microsoft.icon']);

    const guarded = deploy({ bindings: { ACCESS_AUD: 'aud', ACCESS_TEAM_DOMAIN: 'https://runner-test.cloudflareaccess.com' } });
    expect((await fetch(new URL('/favicon.ico', await guarded.ready))).status).toBe(403);
    await guarded.dispose();
});

test('the detected time zone is stored once, a chosen one replaces it, and the dashboard follows it', async () => {
    const fresh = deploy();
    const base = await fresh.ready;
    const { cookie: token, owner } = await claim(fresh);
    const headers = { Cookie: token };
    const stored = async () => (await owner.member(token, base.origin))!.timezone;
    const save = async (timezone: string, detected: boolean, own: Record<string, string> = headers) =>
        (await call('saveTimezone', 'POST', own, { timezone, detected }, base)).text();

    expect(await stored()).toBeNull();
    expect(await save('Asia/Tokyo', true, {})).toContain('/sign-in');
    expect(await save('Mars/Olympus', false)).toContain('Unknown time zone.');
    expect(await stored()).toBeNull();
    await save('Asia/Tokyo', true);
    expect(await stored()).toBe('Asia/Tokyo');
    await save('Europe/Paris', true);
    expect(await stored()).toBe('Asia/Tokyo');
    await save('Europe/Paris', false);
    expect(await stored()).toBe('Europe/Paris');
    expect(await (await call('getSnapshot', 'GET', headers, { days: 7 }, base)).text()).toContain('Europe/Paris');
    expect((await fetch(new URL('/settings', base), { headers })).status).toBe(200);
    await fresh.dispose();
});

test.concurrent(
    'saving a time zone tells that user’s sessions to refetch, and a detected zone that changes nothing is silent',
    async () => {
        const { fresh, base, owner, token, other, session } = await twoSessions();
        const staying = await connect(fresh, base, session(other));
        await call('saveTimezone', 'POST', { Cookie: token }, { timezone: 'Asia/Tokyo', detected: false }, base);
        await Promise.race([staying.next(), Bun.sleep(3000)]);
        expect(staying.messages).toEqual([[[...liveKeys.session]]]);
        await call('saveTimezone', 'POST', { Cookie: token }, { timezone: 'Europe/Paris', detected: true }, base);
        await owner.recordJob('after-zone', repository, workflowJob as never);
        await Promise.race([staying.next(), Bun.sleep(3000)]);
        expect(staying.messages).toEqual([[[...liveKeys.session]], written]);
        staying.socket.close();
        await fresh.dispose();
    },
    60_000
);

test('the old team and health pages send an admin to their Settings tabs', async () => {
    const admin = await signIn(origin);
    expect((await open(origin, '/team', admin)).slice(0, 2)).toEqual([307, '/settings/team']);
    expect((await open(origin, '/settings/team', admin))[0]).toBe(200);
    expect((await open(origin, '/health', admin)).slice(0, 2)).toEqual([307, '/settings/health']);
    expect((await open(origin, '/settings/health', admin))[0]).toBe(200);
});

test('uninstalling needs the typed word on the server', async () => {
    const fresh = deploy();
    const base = await fresh.ready;
    const { cookie: token } = await claim(fresh);
    const headers = { Cookie: token };
    const owner = await coordinator(fresh);
    const signedIn = async () => (await owner.member(token, base.origin)) !== null;

    expect(await (await call('uninstall', 'POST', headers, { confirmation: 'Uninstall' }, base)).text()).toContain('Type uninstall to confirm.');
    expect(await signedIn()).toBe(true);
    expect((await call('uninstall', 'POST', headers, { confirmation: 'uninstall' }, base)).status).toBe(200);
    expect(await signedIn()).toBe(false);
    const sql = await storage(fresh);
    expect(await sql.exec('SELECT 1 FROM user UNION ALL SELECT 1 FROM session UNION ALL SELECT 1 FROM account')).toEqual([]);
    await fresh.dispose();
});
