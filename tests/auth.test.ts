import { afterAll, beforeAll, expect, test } from 'bun:test';
import { pbkdf2Sync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Miniflare } from 'miniflare';
import { releaseLimits } from '../app/lib/limits';
import { livePath, sessionEnded, signedOutMessage } from '../app/lib/session';
import type { Role } from '../app/lib/team';
import { buildApp, call, deploy } from './app';
import { fakeGitHub, githubUsers } from './github-api';
import { authRequest, cookiesOf, coordinator, email, password, storage } from './runtime';

const runtimes: Miniflare[] = [];
const directories: string[] = [];

beforeAll(buildApp, 180_000);

afterAll(async () => {
    await Promise.all(runtimes.map((runtime) => runtime.dispose()));
    await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
});

async function installation(options: Record<string, unknown> = {}) {
    const github = fakeGitHub();
    const runtime = deploy({ outboundService: (request: Request) => github.handle(request), ...options });
    runtimes.push(runtime);
    const base = await runtime.ready;
    const owner = await coordinator(runtime);
    const sql = await storage(runtime);
    const post = (path: string, options?: Parameters<typeof authRequest>[2]) => fetch(...authRequest(base.origin, path, options));
    const code = async () => (await owner.issueSetupCode()).code!;
    const signUp = (setupCode: string | undefined, address = email) =>
        post('sign-up/email', { body: { name: 'owner', email: address, password, setupCode } });
    const signIn = (secret = password, headers?: Record<string, string>) => post('sign-in/email', { body: { email, password: secret }, headers });
    const member = (cookie: string) => owner.member(cookie, base.origin);
    const server = (name: string, cookie: string, method: 'GET' | 'POST' = 'POST', data?: unknown) =>
        call(base, name, method, { Cookie: cookie }, data);
    const page = async (path: string, cookie: string) => {
        const response = await fetch(new URL(path, base), { redirect: 'manual', headers: { Cookie: cookie } });
        return [response.status, response.headers.get('Location'), await response.text()] as const;
    };
    const claim = async () => cookiesOf(await signUp(await code()));
    const connectApp = async (admin: string) => {
        const manifest = await (await server('startManifest', admin, 'POST', { organization: 'DefectiveCode', name: 'runner' })).text();
        await page(`/github/created?code=good-code&state=${manifest.match(/state=([0-9a-f]{64})/)![1]}`, admin);
    };
    const authorize = async (path: 'sign-in/social' | 'link-social', login: string, cookie?: string) => {
        const started = await post(path, { cookie, body: { provider: 'github', callbackURL: '/', errorCallbackURL: '/sign-in' } });
        const url = new URL(((await started.json()) as { url: string }).url);
        const callback = new URL('/api/auth/callback/github', base);
        callback.search = `code=${login}&state=${url.searchParams.get('state')}`;
        const jar = [cookie, cookiesOf(started)].filter(Boolean).join('; ');
        const returned = await fetch(callback, { redirect: 'manual', headers: { Cookie: jar } });
        const session = returned.headers.getSetCookie().find((value) => value.startsWith('__Host-runner_session='));
        return { url, location: returned.headers.get('Location')!, cookie: session?.split(';')[0] };
    };
    const invite = (admin: string, login: string, role: Role) => server('inviteMember', admin, 'POST', { login, role });
    const join = async (admin: string, login: string, role: Role) => {
        expect((await invite(admin, login, role)).status).toBe(200);
        return (await authorize('sign-in/social', login)).cookie!;
    };
    const userId = async (cookie: string) => (await member(cookie))!.id;
    const count = async (table: string) => (await sql.exec(`SELECT COUNT(*) AS total FROM ${table}`))[0].total;
    return {
        github,
        runtime,
        base,
        owner,
        sql,
        post,
        code,
        signUp,
        signIn,
        member,
        server,
        page,
        claim,
        connectApp,
        authorize,
        invite,
        join,
        userId,
        count,
    };
}

test('only a setup code creates the first admin, once, with a PBKDF2 password', async () => {
    const { signUp, code, sql, member, count, owner } = await installation();
    const issued = await code();
    expect((await signUp(undefined)).status).toBe(403);
    expect((await signUp('ZZZZ-ZZZZ-ZZZZ')).status).toBe(403);
    expect(await count('user')).toBe(0);

    const results = await Promise.all([signUp(issued.toLowerCase()), signUp(issued, 'other@example.com')]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 403]);
    expect(await sql.exec('SELECT role FROM user')).toEqual([{ role: 'admin' }]);
    expect(await count('setup_code')).toBe(0);
    expect(await member(cookiesOf(results.find(({ status }) => status === 200)!))).toMatchObject({ role: 'admin', password: true, github: false });
    expect(await owner.issueSetupCode()).toEqual({ claimed: true, code: null });
    expect(await owner.requestSetupCode('again')).toEqual({ error: 'refused' });

    const [{ password: stored }] = await sql.exec<{ password: string }>('SELECT password FROM account');
    const [salt, hash] = stored.split(':');
    expect(pbkdf2Sync(password, Buffer.from(salt, 'hex'), 100_000, 32, 'sha256').toString('hex')).toBe(hash);
}, 60_000);

test('password attempts are limited per client address', async () => {
    const { claim, signIn } = await installation();
    await claim();
    const guesser = { 'cf-connecting-ip': '198.51.100.9' };
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) statuses.push((await signIn('wrong password here', guesser)).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    expect((await signIn(password, guesser)).status).toBe(429);
    expect((await signIn(password, { 'cf-connecting-ip': '198.51.100.10' })).status).toBe(200);
}, 60_000);

test('an invited GitHub user signs in with the invited role and an uninvited one gets no session', async () => {
    const { claim, connectApp, authorize, invite, member, count, sql, base, server } = await installation();
    const admin = await claim();
    expect((await invite(admin, 'nobody', 'viewer')).status).toBe(409);
    await connectApp(admin);

    const refused = await authorize('sign-in/social', 'octocat');
    expect(refused.url.origin + refused.url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(refused.url.searchParams.get('client_id')).toBe('client');
    expect(refused.url.searchParams.get('redirect_uri')).toBe(`${base.origin}/api/auth/callback/github`);
    expect(refused.location).toContain('/sign-in?error=not_invited');
    expect(refused.cookie).toBeUndefined();
    expect([await count('user'), await count('session')]).toEqual([1, 1]);

    expect((await invite(admin, 'OctoCat', 'viewer')).status).toBe(200);
    expect(await (await server('getTeam', admin, 'GET')).text()).toContain('octocat');
    const joined = await authorize('sign-in/social', 'octocat');
    expect(await member(joined.cookie!)).toMatchObject({ role: 'viewer', name: 'octocat', github: true, password: false });
    expect(await count('invite')).toBe(0);
    expect(await sql.exec("SELECT account_id, access_token, refresh_token FROM account WHERE provider_id = 'github'")).toEqual([
        { account_id: String(githubUsers.octocat.id), access_token: null, refresh_token: null },
    ]);

    expect(await member((await authorize('sign-in/social', 'octocat')).cookie!)).toMatchObject({ role: 'viewer' });
    expect(await count('user')).toBe(2);
    expect((await invite(admin, 'octocat', 'admin')).status).toBe(409);
}, 60_000);

test('the claiming admin links GitHub and then signs in with it, keeping the admin role and password', async () => {
    const { claim, connectApp, authorize, invite, member, signIn, count } = await installation();
    const admin = await claim();
    await connectApp(admin);
    await invite(admin, 'hubot', 'viewer');

    const linked = await authorize('link-social', 'hubot', admin);
    expect(linked.location).toBe('/');
    expect(await member(admin)).toMatchObject({ role: 'admin', name: 'hubot', github: true, password: true });
    expect(await count('invite')).toBe(0);
    expect(await member((await authorize('sign-in/social', 'hubot')).cookie!)).toMatchObject({ role: 'admin' });
    expect((await signIn()).status).toBe(200);
    expect((await authorize('link-social', 'octocat', admin)).location).toContain('error=github_already_linked');
    expect([await count('user'), await count("account WHERE provider_id = 'github'")]).toEqual([1, 1]);
}, 60_000);

test('viewers read everything and every mutation refuses them on the server', async () => {
    const { claim, connectApp, join, server, page, userId, owner, sql, post, count } = await installation();
    const admin = await claim();
    await connectApp(admin);
    const viewer = await join(admin, 'octocat', 'viewer');
    await server('inviteMember', admin, 'POST', { login: 'hubot', role: 'viewer' });
    const adminId = await userId(admin);
    const state = async () => [
        await owner.settings(),
        await sql.exec('SELECT id, role FROM user ORDER BY id'),
        await sql.exec('SELECT github_id, role FROM invite'),
        await count('github_states'),
        await count('app'),
    ];
    const before = await state();

    for (const [name, data, method] of [
        ['saveLimits', { ...releaseLimits, concurrent: 2 }],
        ['startManifest', { organization: 'DefectiveCode', name: 'runner' }],
        ['startInstallation', undefined],
        ['uninstall', { confirmation: 'uninstall' }],
        ['getRegisteredApp', undefined, 'GET'],
        ['getTeam', undefined, 'GET'],
        ['inviteMember', { login: 'octocat', role: 'admin' }],
        ['cancelInvite', { githubId: String(githubUsers.hubot.id) }],
        ['changeMemberRole', { id: adminId, role: 'viewer' }],
        ['removeTeamMember', { id: adminId }],
    ] as const) {
        const response = await server(name, viewer, method ?? 'POST', data);
        expect([name, response.status, (await response.text()).includes('Only an admin')]).toEqual([name, 403, true]);
    }
    for (const path of ['/github/created?code=second-code&state=x', '/github/installed?installation_id=99']) {
        expect([path, (await page(path, viewer))[0]]).toEqual([path, 403]);
    }
    for (const path of ['/setup', '/team', '/uninstall']) expect([path, ...(await page(path, viewer)).slice(0, 2)]).toEqual([path, 307, '/']);
    for (const path of ['update-user', 'unlink-account', 'get-access-token']) {
        expect((await post(path, { cookie: viewer, body: { name: 'admin', providerId: 'github' } })).status).toBe(404);
    }
    expect(await state()).toEqual(before);

    for (const path of ['/', '/health', '/builder']) expect([path, (await page(path, viewer))[0]]).toEqual([path, 200]);
    expect((await server('getSnapshot', viewer, 'GET', { days: 7 })).status).toBe(200);
    expect((await server('getLimits', viewer, 'GET')).status).toBe(200);
    expect((await page('/', viewer))[2]).not.toContain('Runner limits');
    expect((await page('/', admin))[2]).toContain('Runner limits');
}, 90_000);

test('the last admin stays, and removing a member revokes their sessions and socket', async () => {
    const { claim, connectApp, join, server, member, userId, authorize, runtime, base, count } = await installation();
    const admin = await claim();
    await connectApp(admin);
    const adminId = await userId(admin);

    for (const [name, data] of [
        ['changeMemberRole', { id: adminId, role: 'viewer' }],
        ['removeTeamMember', { id: adminId }],
    ] as const) {
        const response = await server(name, admin, 'POST', data);
        expect([name, response.status, (await response.text()).includes('last admin')]).toEqual([name, 409, true]);
    }
    expect(await member(admin)).toMatchObject({ role: 'admin' });

    const second = await join(admin, 'octocat', 'viewer');
    const id = await userId(second);
    const upgrade = await runtime.dispatchFetch(`${base.origin}${livePath}`, {
        headers: { Upgrade: 'websocket', Origin: base.origin, Cookie: second },
    });
    const socket = upgrade.webSocket!;
    const messages: string[] = [];
    const closed = Promise.withResolvers<number>();
    socket.addEventListener('message', ({ data }) => messages.push(String(data)));
    socket.addEventListener('close', ({ code }) => closed.resolve(code));
    socket.accept();

    expect((await server('removeTeamMember', admin, 'POST', { id })).status).toBe(200);
    expect(await closed.promise).toBe(sessionEnded);
    expect(messages).toEqual([signedOutMessage]);
    expect(await member(second)).toBeNull();
    expect([await count('user'), await count('session'), await count('account')]).toEqual([1, 1, 1]);
    expect((await authorize('sign-in/social', 'octocat')).location).toContain('error=not_invited');

    const other = await join(admin, 'hubot', 'admin');
    expect((await server('changeMemberRole', other, 'POST', { id: adminId, role: 'viewer' })).status).toBe(200);
    expect(await member(admin)).toMatchObject({ role: 'viewer' });
    expect((await server('changeMemberRole', other, 'POST', { id: await userId(other), role: 'viewer' })).status).toBe(409);
}, 90_000);

test('changing the password and signing out other sessions', async () => {
    const { claim, post, signIn, member } = await installation();
    const current = await claim();
    const other = cookiesOf(await signIn());
    const replacement = 'another long password';
    const change = (currentPassword: string) => post('change-password', { cookie: current, body: { currentPassword, newPassword: replacement } });

    expect((await change('wrong password here')).status).toBe(400);
    expect((await change(password)).status).toBe(200);
    expect((await signIn(password)).status).toBe(401);
    expect((await signIn(replacement)).status).toBe(200);
    expect(await member(other)).not.toBeNull();

    expect((await post('revoke-other-sessions', { cookie: current })).status).toBe(200);
    expect(await member(other)).toBeNull();
    expect(await member(current)).not.toBeNull();
}, 60_000);

test('RESET_OWNER removes every account and invite once per deployed version and issues a new code', async () => {
    const directory = await mkdtemp(`${tmpdir()}/auth-`);
    directories.push(directory);
    const persisted = { resourcePersistencePath: directory };
    const first = await installation(persisted);
    const admin = await first.claim();
    await first.connectApp(admin);
    await first.join(admin, 'octocat', 'viewer');
    await first.invite(admin, 'hubot', 'viewer');
    await first.runtime.dispose();

    const reset = await installation({ ...persisted, bindings: { RESET_OWNER: 'true' } });
    expect(await reset.member(admin)).toBeNull();
    for (const table of ['user', 'session', 'account', 'invite', 'verification']) expect([table, await reset.count(table)]).toEqual([table, 0]);
    const replacement = await reset.claim();
    await reset.runtime.dispose();

    const restarted = await installation({ ...persisted, bindings: { RESET_OWNER: 'true', RESTARTED: 'same version' } });
    expect(await restarted.member(replacement)).not.toBeNull();
    expect(await restarted.owner.issueSetupCode()).toEqual({ claimed: true, code: null });
}, 90_000);

test('wrong setup codes are limited per client address', async () => {
    const { code, post } = await installation();
    const issued = await code();
    const attempt = (setupCode: string, address: string) =>
        post('sign-up/email', {
            body: { name: 'owner', email, password, setupCode },
            headers: { 'cf-connecting-ip': address },
        });
    for (let guess = 0; guess < 5; guess++) expect((await attempt('AAAA-AAAA-AAAA', '198.51.100.9')).status).toBe(403);
    expect((await attempt(issued, '198.51.100.9')).status).toBe(429);
    expect((await attempt(issued, '198.51.100.10')).status).toBe(200);
}, 60_000);

test('rolling back to an already reset version keeps the current accounts', async () => {
    const directory = await mkdtemp(`${tmpdir()}/auth-`);
    directories.push(directory);
    const version = async (id: string) => {
        const running = await installation({
            resourcePersistencePath: directory,
            bindings: { RESET_OWNER: 'true', CF_VERSION_METADATA: { id } },
        });
        await running.owner.signInOptions();
        return running;
    };
    await (await version('a')).runtime.dispose();
    const later = await version('b');
    const admin = await later.claim();
    await later.runtime.dispose();

    expect(await (await version('a')).member(admin)).toMatchObject({ role: 'admin' });
}, 90_000);
