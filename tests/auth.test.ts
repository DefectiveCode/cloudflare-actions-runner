import { afterAll, beforeAll, expect, test } from 'bun:test';
import { pbkdf2Sync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Miniflare } from 'miniflare';
import { releaseLimits } from '../app/lib/limits';
import { livePath, sessionEnded, signedOutMessage } from '../app/lib/session';
import type { Role } from '../app/lib/team';
import type { Coordinator } from '../app/server/coordinator';
import {
    auth,
    authRequest,
    buildApp,
    call,
    cookiesOf,
    deploy,
    email,
    password,
    registerApp,
    signIn as passwordSignIn,
    signUp as register,
    visit,
} from './app';
import { fakeGitHub, githubUsers } from './github-api';
import { bundle, coordinator, start, storage } from './runtime';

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
    const post = (path: string, options?: Parameters<typeof auth>[2]) => auth(base, path, options);
    const code = async () => (await owner.issueSetupCode()).code!;
    const signUp = (setupCode: string | undefined, address?: string) => register(base, setupCode, address);
    const signIn = (secret?: string, headers?: Record<string, string>) => passwordSignIn(base, secret, headers);
    const member = (cookie: string) => owner.member(cookie, base.origin);
    const server = (name: string, cookie: string, method: 'GET' | 'POST' = 'POST', data?: unknown) =>
        call(base, name, method, { Cookie: cookie }, data);
    const page = (path: string, cookie: string) => visit(base, path, cookie);
    const claim = async () => cookiesOf(await signUp(await code()));
    const connectApp = (admin: string) => registerApp(base, admin);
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
    for (const [path, method] of [
        ['update-user', 'POST'],
        ['update-session', 'POST'],
        ['unlink-account', 'POST'],
        ['get-access-token', 'POST'],
        ['refresh-token', 'POST'],
        ['account-info', 'GET'],
    ] as const) {
        const response = await post(path, { method, cookie: viewer, body: { name: 'admin', providerId: 'github' } });
        expect([path, response.status]).toEqual([path, 404]);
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
    for (const role of ['admin', 'viewer']) {
        const response = await server('changeMemberRole', admin, 'POST', { id: 'gone', role });
        expect([role, response.status, (await response.text()).includes('no longer a member')]).toEqual([role, 409, true]);
    }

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

test('a setup code reissued while the first claim is still hashing cannot create a second admin', async () => {
    const runtime = start(await bundle('tests/fixture.ts'), {
        bindings: { CF_VERSION_METADATA: { id: 'first' } },
        durableObjects: { COORDINATOR: { className: 'RacingCoordinator', useSQLite: true } },
    });
    runtimes.push(runtime);
    const owner = (await coordinator(runtime)) as unknown as Coordinator & {
        raceClaims(leader: [string, RequestInit], code: string, follower: [string, RequestInit]): Promise<{ statuses: number[]; accepted: number }>;
    };
    const first = (await owner.issueSetupCode()).code!;
    const claimWith = (setupCode: string, address: string) =>
        authRequest('http://runner.test', 'sign-up/email', {
            body: { name: 'owner', email: address, password, setupCode },
            headers: { 'cf-connecting-ip': address === email ? '198.51.100.1' : '198.51.100.2' },
        });

    const result = await owner.raceClaims(claimWith(first, email), 'BBBB-BBBB-BBBB', claimWith('BBBB-BBBB-BBBB', 'second@example.com'));

    expect(result).toEqual({ statuses: [200, 403], accepted: 2 });
    const sql = await storage(runtime, 'RacingCoordinator');
    expect(await sql.exec('SELECT role FROM user')).toEqual([{ role: 'admin' }]);
}, 60_000);

test('a claim that fails after spending its code can be retried with a new one', async () => {
    const { code, post, signUp, owner, count } = await installation();
    const spent = await code();
    const short = await post('sign-up/email', { body: { name: 'owner', email, password: 'short', setupCode: spent } });
    expect(short.status).toBe(400);
    expect(await count('user')).toBe(0);
    expect((await signUp(spent)).status).toBe(403);
    const replacement = (await owner.requestSetupCode('retry')) as { code: string };
    expect((await signUp(replacement.code)).status).toBe(200);
}, 60_000);

test('an invite still looking up GitHub is dropped when its admin loses the right to send it', async () => {
    for (const revoke of ['demoted', 'signed out', 'uninstalled'] as const) {
        const { claim, connectApp, join, invite, userId, server, post, owner, github, count } = await installation();
        const first = await claim();
        await connectApp(first);
        const second = await join(first, 'octocat', 'admin');
        const secondId = await userId(second);
        github.state.beforeUser = async () => {
            github.state.beforeUser = undefined;
            if (revoke === 'demoted') expect((await server('changeMemberRole', first, 'POST', { id: secondId, role: 'viewer' })).status).toBe(200);
            if (revoke === 'signed out') expect((await post('sign-out', { cookie: second })).status).toBe(200);
            if (revoke === 'uninstalled') await owner.uninstall();
        };

        const response = await invite(second, 'hubot', 'admin');

        expect([revoke, response.status, await count('invite')]).toEqual([revoke, 403, 0]);
    }
}, 90_000);

test('OAuth callbacks need the state they started with, once', async () => {
    const { claim, connectApp, invite, post, base, count } = await installation();
    const admin = await claim();
    await connectApp(admin);
    await invite(admin, 'octocat', 'viewer');
    const started = await post('sign-in/social', { body: { provider: 'github', callbackURL: '/', errorCallbackURL: '/sign-in' } });
    const state = new URL(((await started.json()) as { url: string }).url).searchParams.get('state')!;
    const jar = cookiesOf(started);
    const callback = async (value: string, cookie: string) => {
        const url = new URL(`/api/auth/callback/github?code=octocat&state=${value}`, base);
        const response = await fetch(url, { redirect: 'manual', headers: { Cookie: cookie } });
        const signedIn = response.headers.getSetCookie().some((set) => set.startsWith('__Host-runner_session=') && !set.includes('Max-Age=0'));
        return { location: response.headers.get('Location')!, signedIn };
    };
    const rejected = { location: expect.stringContaining('/sign-in?error='), signedIn: false };

    expect(await callback('forged', jar)).toEqual(rejected);
    expect(await callback(state, '')).toEqual(rejected);
    expect(await count('session')).toBe(1);

    const again = await post('sign-in/social', { body: { provider: 'github', callbackURL: '/', errorCallbackURL: '/sign-in' } });
    const fresh = new URL(((await again.json()) as { url: string }).url).searchParams.get('state')!;
    expect(await callback(fresh, cookiesOf(again))).toEqual({ location: '/', signedIn: true });
    expect(await callback(fresh, cookiesOf(again))).toEqual(rejected);
    expect(await count('session')).toBe(2);
}, 60_000);

test('an installed app looks invited users up with the installation token', async () => {
    const { claim, connectApp, invite, server, page, github } = await installation();
    const admin = await claim();
    await invite(admin, 'octocat', 'viewer');
    expect(github.state.userAuthorization).toBeNull();

    await connectApp(admin);
    const install = await (await server('startInstallation', admin)).text();
    await page(`/github/installed?installation_id=99&state=${install.match(/state=([0-9a-f]{64})/)![1]}`, admin);
    expect((await invite(admin, 'hubot', 'viewer')).status).toBe(200);
    expect(github.state.userAuthorization).toBe('token installation-token');
}, 60_000);
