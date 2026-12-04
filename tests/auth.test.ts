import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Miniflare } from 'miniflare';
import { appManifest } from '../app/lib/github-app';
import { releaseLimits } from '../app/lib/limits';
import { claimCookie, livePath, sessionEnded, signedOutMessage } from '../app/lib/session';
import type { Role } from '../app/lib/team';
import {
    auth,
    authorize,
    buildApp,
    call,
    claim as claimInstallation,
    deploy,
    redeem,
    registerApp,
    startGitHubSignIn,
    startManifest,
    stateIn,
    visit,
} from './app';
import { fakeGitHub, githubUsers } from './github-api';
import { repository } from './payloads';
import { coordinator, storage } from './runtime';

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
    const member = (cookie: string) => owner.member(cookie, base.origin);
    const server = (name: string, cookie: string, method: 'GET' | 'POST' = 'POST', data?: unknown) =>
        call(base, name, method, { Cookie: cookie }, data);
    const page = (path: string, cookie: string) => visit(base, path, cookie);
    const claim = async () => (await claimInstallation(runtime)).cookie;
    const claiming = async () => (await redeem(base, await code())).cookie;
    const signIn = (login: string, cookie?: string) => authorize(base, login, cookie);
    const invite = (admin: string, login: string, role: Role) => server('inviteMember', admin, 'POST', { login, role });
    const join = async (admin: string, login: string, role: Role) => {
        expect((await invite(admin, login, role)).status).toBe(200);
        return (await signIn(login)).cookie!;
    };
    const userId = async (cookie: string) => (await member(cookie))!.id;
    const count = async (table: string) => (await sql.exec(`SELECT COUNT(*) AS total FROM ${table}`))[0].total;
    const users = () => sql.exec('SELECT name, role FROM user ORDER BY name');
    return { github, runtime, base, owner, sql, post, code, member, server, page, claim, claiming, signIn, invite, join, userId, count, users };
}

test('a claim session creates the GitHub App, and its first GitHub sign-in becomes the only admin', async () => {
    const { base, signIn, member, count, users, code, owner, sql } = await installation();
    const issued = await code();
    expect((await redeem(base, 'ZZZZ-ZZZZ-ZZZZ')).response.status).toBe(401);
    const held = await redeem(base, issued.toLowerCase());
    expect(held.response.status).toBe(200);
    expect((await redeem(base, issued)).response.status).toBe(401);
    const [{ expires_at }] = await sql.exec<{ expires_at: number }>('SELECT expires_at FROM claim');
    expect(expires_at - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);

    expect(await startManifest(base, held.cookie)).toContain('https://github.com/organizations/DefectiveCode/settings/apps/new');
    expect((await registerApp(base, held.cookie)).slice(0, 2)).toEqual([303, '/sign-in']);
    expect(await count('app')).toBe(1);
    expect(await count('user')).toBe(0);

    const first = await signIn('owner', held.cookie);
    expect(first.url.searchParams.get('redirect_uri')).toBe(`${base.origin}/api/auth/callback/github`);
    expect(await member(first.cookie!)).toMatchObject({ role: 'admin', name: 'owner' });
    expect(await count('claim')).toBe(0);
    expect(await count('setup_code')).toBe(0);
    expect(await owner.issueSetupCode()).toEqual({ claimed: true, code: null });

    const reused = await signIn('octocat', held.cookie);
    expect([reused.location, reused.cookie]).toEqual([expect.stringContaining('error=not_invited'), undefined]);
    expect(await users()).toEqual([{ name: 'owner', role: 'admin' }]);
}, 60_000);

test('a claim session can do nothing but create the app and sign in with GitHub', async () => {
    const { base, claiming, server, page, count, owner, post, runtime } = await installation();
    const held = await claiming();
    await registerApp(base, held);
    const state = async () => [await owner.settings(), await count('app'), await count('user'), await count('invite'), await count('session')];
    const before = await state();

    for (const [name, data, method] of [
        ['saveLimits', { ...releaseLimits, concurrent: 2 }],
        ['startInstallation', undefined],
        ['uninstall', { confirmation: 'uninstall' }],
        ['getRegisteredApp', undefined, 'GET'],
        ['getTeam', undefined, 'GET'],
        ['inviteMember', { login: 'octocat', role: 'admin' }],
        ['getSnapshot', { days: 7 }, 'GET'],
        ['getLimits', undefined, 'GET'],
        ['checkAppDeleted', undefined, 'GET'],
    ] as const) {
        const text = await (await server(name, held, method ?? 'POST', data)).text();
        expect([name, text.includes('/sign-in')]).toEqual([name, true]);
    }
    const again = await (await server('startManifest', held, 'POST', { organization: 'DefectiveCode', name: 'second' })).text();
    expect(again).toContain('already exists');
    for (const path of ['/', '/team', '/setup', '/uninstall', '/github/installed?installation_id=99', `/artifacts/${repository.id}/11`]) {
        expect([path, new URL((await page(path, held))[1]!, base).pathname]).toEqual([path, '/sign-in']);
    }
    const live = await runtime.dispatchFetch(`${base.origin}${livePath}`, { headers: { Upgrade: 'websocket', Origin: base.origin, Cookie: held } });
    expect(live.status).toBe(401);
    expect((await post('revoke-other-sessions', { cookie: held })).status).toBe(401);
    expect(await state()).toEqual(before);
}, 60_000);

test('a GitHub sign-in with neither a live claim nor an invite gets no session', async () => {
    const { base, claiming, signIn, count, sql } = await installation();
    const held = await claiming();
    await registerApp(base, held);

    for (const cookie of [undefined, `${claimCookie}=forged`]) {
        const refused = await signIn('octocat', cookie);
        expect([refused.location, refused.cookie]).toEqual([expect.stringContaining('/sign-in?error=not_invited'), undefined]);
    }
    await sql.exec('UPDATE claim SET expires_at = 1');
    const expired = await signIn('owner', held);
    expect([expired.location, expired.cookie]).toEqual([expect.stringContaining('error=not_invited'), undefined]);
    expect([await count('user'), await count('session'), await count('account')]).toEqual([0, 0, 0]);
    expect((await visit(base, '/github/created?code=good-code&state=x', held)).slice(0, 2)).toEqual([303, '/sign-in']);
}, 60_000);

test('a claim replaced while its sign-in is in flight cannot create a second admin', async () => {
    const { base, claiming, owner, github, users } = await installation();
    const first = await claiming();
    await registerApp(base, first);
    const slow = await startGitHubSignIn(base, 'octocat', first);
    let second: string | undefined;
    github.state.beforeProfile = async () => {
        github.state.beforeProfile = undefined;
        const { code } = (await owner.requestSetupCode('again')) as { code: string };
        second = (await authorize(base, 'hubot', (await redeem(base, code)).cookie)).cookie;
    };

    const refused = await slow.finish();

    expect(second).toBeDefined();
    expect(refused.cookie).toBeUndefined();
    expect(await users()).toEqual([{ name: 'hubot', role: 'admin' }]);
}, 60_000);

test('two sign-ins racing on one claim create exactly one admin', async () => {
    const { base, claiming, github, users, count } = await installation();
    const held = await claiming();
    await registerApp(base, held);
    const [first, second] = [await startGitHubSignIn(base, 'octocat', held), await startGitHubSignIn(base, 'hubot', held)];
    const both = Promise.withResolvers<void>();
    let waiting = 0;
    github.state.beforeProfile = () => {
        if (++waiting === 2) both.resolve();
        return both.promise;
    };

    const results = await Promise.all([first.finish(), second.finish()]);

    expect(results.filter(({ cookie }) => cookie)).toHaveLength(1);
    expect(await users()).toEqual([{ name: expect.any(String), role: 'admin' }]);
    expect(await count('session')).toBe(1);
}, 60_000);

test('setup code attempts are limited per client address', async () => {
    const { base, code } = await installation();
    const issued = await code();
    const attempt = async (value: string, address: string) => (await redeem(base, value, { 'cf-connecting-ip': address })).response.status;
    for (let guess = 0; guess < 5; guess++) expect(await attempt('AAAA-AAAA-AAAA', '198.51.100.9')).toBe(401);
    expect(await attempt(issued, '198.51.100.9')).toBe(429);
    expect(await attempt(issued, '198.51.100.10')).toBe(200);
}, 60_000);

test('there is no email or password sign-in', async () => {
    const { claim, post, count } = await installation();
    await claim();
    const body = { name: 'someone', email: 'someone@example.com', password: 'correct horse battery' };
    for (const path of ['sign-up/email', 'sign-in/email']) {
        const response = await post(path, { body });
        expect([path, response.status, response.headers.getSetCookie()]).toEqual([path, 404, []]);
    }
    expect([await count('user'), await count('session')]).toEqual([1, 1]);
}, 60_000);

test('an invited GitHub user signs in with the invited role and an uninvited one gets no session', async () => {
    const { claim, signIn, invite, member, count, sql, server } = await installation();
    const admin = await claim();

    const refused = await signIn('octocat');
    expect(refused.url.origin + refused.url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(refused.url.searchParams.get('client_id')).toBe('client');
    expect(refused.location).toContain('/sign-in?error=not_invited');
    expect(refused.cookie).toBeUndefined();
    expect([await count('user'), await count('session')]).toEqual([1, 1]);
    expect((await invite(admin, 'nobody', 'viewer')).status).toBe(409);

    expect((await invite(admin, 'OctoCat', 'viewer')).status).toBe(200);
    expect(await (await server('getTeam', admin, 'GET')).text()).toContain('octocat');
    const joined = await signIn('octocat');
    expect(await member(joined.cookie!)).toMatchObject({ role: 'viewer', name: 'octocat' });
    expect(await count('invite')).toBe(0);
    expect(await sql.exec('SELECT access_token, refresh_token FROM account WHERE account_id = ?', String(githubUsers.octocat.id))).toEqual([
        { access_token: null, refresh_token: null },
    ]);

    expect(await member((await signIn('octocat')).cookie!)).toMatchObject({ role: 'viewer' });
    expect(await count('user')).toBe(2);
    expect((await invite(admin, 'octocat', 'admin')).status).toBe(409);
}, 60_000);

test('viewers read everything and every mutation refuses them on the server', async () => {
    const { claim, join, server, page, userId, owner, sql, post, count } = await installation();
    const admin = await claim();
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
        ['link-social', 'POST'],
        ['sign-up/email', 'POST'],
        ['sign-in/email', 'POST'],
        ['change-password', 'POST'],
        ['verify-password', 'POST'],
        ['request-password-reset', 'POST'],
        ['reset-password', 'POST'],
        ['unlink-account', 'POST'],
        ['get-access-token', 'POST'],
        ['refresh-token', 'POST'],
        ['account-info', 'GET'],
    ] as const) {
        const response = await post(path, { method, cookie: viewer, body: { name: 'admin', providerId: 'github', provider: 'github' } });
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
    const { claim, join, server, member, userId, signIn, runtime, base, count } = await installation();
    const admin = await claim();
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
    expect((await signIn('octocat')).location).toContain('error=not_invited');

    const other = await join(admin, 'hubot', 'admin');
    expect((await server('changeMemberRole', other, 'POST', { id: adminId, role: 'viewer' })).status).toBe(200);
    expect(await member(admin)).toMatchObject({ role: 'viewer' });
    expect((await server('changeMemberRole', other, 'POST', { id: await userId(other), role: 'viewer' })).status).toBe(409);
}, 90_000);

test('signing out other sessions keeps the current one', async () => {
    const { claim, post, signIn, member } = await installation();
    const current = await claim();
    const other = (await signIn('owner')).cookie!;

    expect((await post('revoke-other-sessions', { cookie: current })).status).toBe(200);
    expect(await member(other)).toBeNull();
    expect(await member(current)).not.toBeNull();
}, 60_000);

test('an invite still looking up GitHub is dropped when its admin loses the right to send it', async () => {
    for (const revoke of ['demoted', 'signed out', 'uninstalled'] as const) {
        const { claim, join, invite, userId, server, post, owner, github, count } = await installation();
        const first = await claim();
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
    const { claim, invite, base, count } = await installation();
    const admin = await claim();
    await invite(admin, 'octocat', 'viewer');
    const rejected = { location: expect.stringContaining('/sign-in?error='), cookie: undefined };
    const started = await startGitHubSignIn(base, 'octocat');

    expect(await started.finish('forged')).toEqual(rejected);
    expect(await started.finish(undefined, '')).toEqual(rejected);
    expect(await count('session')).toBe(1);

    const again = await startGitHubSignIn(base, 'octocat');
    expect(await again.finish()).toEqual({ location: '/', cookie: expect.any(String) });
    expect(await again.finish()).toEqual(rejected);
    expect(await count('session')).toBe(2);
}, 60_000);

test('an installed app looks invited users up with the installation token', async () => {
    const { claim, invite, server, page, github } = await installation();
    const admin = await claim();
    await invite(admin, 'octocat', 'viewer');
    expect(github.state.userAuthorization).toBeNull();

    const install = await (await server('startInstallation', admin)).text();
    await page(`/github/installed?installation_id=99&state=${install.match(/state=([0-9a-f]{64})/)![1]}`, admin);
    expect((await invite(admin, 'hubot', 'viewer')).status).toBe(200);
    expect(github.state.userAuthorization).toBe('token installation-token');
}, 60_000);

test('RESET_OWNER removes accounts and invites, keeps the app and runner data, and a claim goes straight to sign-in', async () => {
    const directory = await mkdtemp(`${tmpdir()}/auth-`);
    directories.push(directory);
    const persisted = { resourcePersistencePath: directory };
    const first = await installation(persisted);
    const admin = await first.claim();
    await first.join(admin, 'octocat', 'viewer');
    await first.invite(admin, 'hubot', 'viewer');
    await first.sql.exec("INSERT INTO repositories (repo_id, full_name) VALUES (7, 'acme/widgets')");
    await first.runtime.dispose();

    const reset = await installation({ ...persisted, bindings: { RESET_OWNER: 'true' } });
    expect(await reset.member(admin)).toBeNull();
    for (const table of ['user', 'session', 'account', 'invite', 'verification', 'claim']) {
        expect([table, await reset.count(table)]).toEqual([table, 0]);
    }
    expect([await reset.count('app'), await reset.count('repositories')]).toEqual([1, 1]);
    const held = await reset.claiming();
    expect(await reset.owner.claimant(held)).toMatchObject({ github: true });
    const replacement = (await reset.signIn('hubot', held)).cookie!;
    expect(await reset.member(replacement)).toMatchObject({ role: 'admin' });
    await reset.runtime.dispose();

    const restarted = await installation({ ...persisted, bindings: { RESET_OWNER: 'true', RESTARTED: 'same version' } });
    expect(await restarted.member(replacement)).not.toBeNull();
    expect(await restarted.owner.issueSetupCode()).toEqual({ claimed: true, code: null });
}, 90_000);

test('rolling back to an already reset version keeps the current accounts', async () => {
    const directory = await mkdtemp(`${tmpdir()}/auth-`);
    directories.push(directory);
    const version = async (id: string) => {
        const running = await installation({
            resourcePersistencePath: directory,
            bindings: { RESET_OWNER: 'true', CF_VERSION_METADATA: { id } },
        });
        await running.owner.settings();
        return running;
    };
    await (await version('a')).runtime.dispose();
    const later = await version('b');
    const admin = await later.claim();
    await later.runtime.dispose();

    expect(await (await version('a')).member(admin)).toMatchObject({ role: 'admin' });
}, 90_000);

test('each sign-in stores the verified primary email without touching identity or role', async () => {
    const { claim, invite, signIn, sql, github, member, count } = await installation();
    const admin = await claim();
    await invite(admin, 'octocat', 'viewer');
    const stored = async () =>
        (await sql.exec('SELECT email, contact_email, role FROM user WHERE name = ?', 'octocat'))[0] as Record<string, string | null>;
    const identity = { email: `${githubUsers.octocat.id}@github.invalid`, role: 'viewer' };
    const addresses = (primary: string, verified = true) => [
        { email: 'secondary@example.com', primary: false, verified: true },
        { email: primary, primary: true, verified },
    ];
    const signInWith = async (emails: object[], emailStatus?: number) => {
        Object.assign(github.state, { emails, emailStatus });
        const { cookie } = await signIn('octocat');
        expect(await member(cookie!)).toMatchObject({ role: 'viewer' });
        return stored();
    };

    expect(await signInWith(addresses('first@example.com'))).toEqual({ ...identity, contact_email: 'first@example.com' });
    expect(await signInWith(addresses('second@example.com'))).toEqual({ ...identity, contact_email: 'second@example.com' });
    expect(await signInWith([], 403)).toEqual({ ...identity, contact_email: null });
    expect(await signInWith(addresses('third@example.com'))).toEqual({ ...identity, contact_email: 'third@example.com' });
    expect(await signInWith(addresses('unverified@example.com', false))).toEqual({ ...identity, contact_email: null });
    expect(await count('user')).toBe(2);
}, 60_000);

test('a first sign-in works on an app that cannot read email addresses', async () => {
    const { claim, sql, github } = await installation();
    github.state.emailStatus = 403;
    await claim();
    expect(await sql.exec('SELECT contact_email FROM user')).toEqual([{ contact_email: null }]);
}, 60_000);

test('the manifest asks only for permissions GitHub accepts in a manifest', () => {
    expect(Object.keys(appManifest('https://runners.example', 'runner').default_permissions)).toEqual([
        'administration',
        'checks',
        'actions',
        'contents',
        'metadata',
    ]);
});

test('an app still converting on GitHub is dropped when its admin loses the right to create it', async () => {
    for (const revoke of ['demoted', 'signed out', 'uninstalled'] as const) {
        const { base, claim, join, userId, server, post, owner, github, sql, count } = await installation();
        const first = await claim();
        const second = await join(first, 'octocat', 'admin');
        const secondId = await userId(second);
        await sql.exec('DELETE FROM app');
        github.state.beforeConversion = async () => {
            github.state.beforeConversion = undefined;
            if (revoke === 'demoted') expect((await server('changeMemberRole', first, 'POST', { id: secondId, role: 'viewer' })).status).toBe(200);
            if (revoke === 'signed out') expect((await post('sign-out', { cookie: second })).status).toBe(200);
            if (revoke === 'uninstalled') await owner.uninstall();
        };

        const [status] = await registerApp(base, second);

        expect([revoke, status, await count('app')]).toEqual([revoke, 403, 0]);
    }
}, 90_000);

test('an app still converting on GitHub is dropped when the claim that started it ends', async () => {
    for (const revoke of ['replaced', 'expired'] as const) {
        const { base, claiming, owner, github, sql, count } = await installation();
        const held = await claiming();
        github.state.beforeConversion = async () => {
            github.state.beforeConversion = undefined;
            if (revoke === 'expired') await sql.exec('UPDATE claim SET expires_at = 1');
            if (revoke === 'replaced') await redeem(base, ((await owner.requestSetupCode('again')) as { code: string }).code);
        };

        const [status] = await registerApp(base, held);

        expect([revoke, status, await count('app')]).toEqual([revoke, 403, 0]);
    }
}, 90_000);

test('an installation still listing repositories is not adopted once its admin loses the right to connect it', async () => {
    for (const revoke of ['demoted', 'signed out', 'uninstalled'] as const) {
        const { claim, join, userId, server, post, page, owner, github, count } = await installation();
        const first = await claim();
        const second = await join(first, 'octocat', 'admin');
        const secondId = await userId(second);
        const install = await (await server('startInstallation', second)).text();
        github.state.beforeRepositories = async () => {
            github.state.beforeRepositories = undefined;
            if (revoke === 'demoted') expect((await server('changeMemberRole', first, 'POST', { id: secondId, role: 'viewer' })).status).toBe(200);
            if (revoke === 'signed out') expect((await post('sign-out', { cookie: second })).status).toBe(200);
            if (revoke === 'uninstalled') await owner.uninstall();
        };

        const [status] = await page(`/github/installed?installation_id=99&state=${stateIn(install)}`, second);

        expect([revoke, status, await count('app WHERE installation_id IS NOT NULL')]).toEqual([revoke, 403, 0]);
    }
}, 90_000);

test('a claim lasts thirty minutes, or less when its code expires sooner', async () => {
    const { base, code, sql } = await installation();
    const minutes = async () => {
        const [{ expires_at }] = await sql.exec<{ expires_at: number }>('SELECT expires_at FROM claim');
        return (expires_at - Date.now()) / 60_000;
    };

    await redeem(base, await code());
    expect(await minutes()).toBeGreaterThan(29);
    expect(await minutes()).toBeLessThanOrEqual(30);

    const { code: second } = (await (await coordinator(runtimes.at(-1)!)).requestSetupCode('soon')) as { code: string };
    await sql.exec('UPDATE setup_code SET expires_at = ?', Date.now() + 60_000);
    await redeem(base, second);
    expect(await minutes()).toBeLessThanOrEqual(1);
}, 60_000);

test('the first admin must finish the sign-in their own claim started', async () => {
    const { base, claiming, owner, count, users } = await installation();
    const first = await claiming();
    await registerApp(base, first);
    const unclaimed = await startGitHubSignIn(base, 'octocat');
    const replaced = await startGitHubSignIn(base, 'octocat', first);
    const { code } = (await owner.requestSetupCode('again')) as { code: string };
    const second = (await redeem(base, code)).cookie;
    const withClaim = (started: Awaited<ReturnType<typeof startGitHubSignIn>>) =>
        started.finish(undefined, [second, started.cookies].filter(Boolean).join('; '));

    for (const started of [unclaimed, replaced]) {
        const result = await withClaim(started);
        expect([result.location, result.cookie]).toEqual([expect.stringContaining('error='), undefined]);
    }
    expect(await count('user')).toBe(0);
    expect((await authorize(base, 'hubot', second)).cookie).toBeDefined();
    expect(await users()).toEqual([{ name: 'hubot', role: 'admin' }]);
}, 60_000);

test('the OAuth state cookie is host-only', async () => {
    const { base, claiming } = await installation();
    await registerApp(base, await claiming());
    const started = await auth(base, 'sign-in/social', { body: { provider: 'github', callbackURL: '/' } });
    const cookies = started.headers.getSetCookie();

    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toStartWith('__Host-runner_oauth_state=');
    for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) expect(cookies[0]).toContain(attribute);
    expect(cookies[0]).not.toMatch(/Domain=/i);
}, 60_000);

test('a first sign-in that fails part way keeps the claim and can be retried', async () => {
    for (const table of ['user', 'account']) {
        const { base, claiming, sql, signIn, count, users } = await installation();
        const held = await claiming();
        await registerApp(base, held);
        await sql.exec(`CREATE TRIGGER broken BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'broken'); END`);

        expect((await signIn('owner', held)).cookie).toBeUndefined();
        expect([table, await count('user'), await count('account'), await count('claim')]).toEqual([table, 0, 0, 1]);

        await sql.exec('DROP TRIGGER broken');
        expect((await signIn('owner', held)).cookie).toBeDefined();
        expect(await users()).toEqual([{ name: 'owner', role: 'admin' }]);
    }
}, 90_000);

test('starting GitHub sign-in or redeeming a code needs this origin, with or without cookies', async () => {
    const { base, claiming, count } = await installation();
    await registerApp(base, await claiming());
    const issued = ((await (await coordinator(runtimes.at(-1)!)).requestSetupCode('origin')) as { code: string }).code;
    const claims = () => count('setup_code');
    const before = await claims();

    for (const origin of ['https://attacker.example', '']) {
        const social = await auth(base, 'sign-in/social', { headers: { Origin: origin }, body: { provider: 'github', callbackURL: '/' } });
        const redeemed = await redeem(base, issued, { Origin: origin });
        expect([origin, social.status, social.headers.getSetCookie(), redeemed.response.status]).toEqual([origin, 403, [], 403]);
    }
    expect(await claims()).toBe(before);
}, 60_000);

test('an admin demoted between the check and the write changes nothing', async () => {
    const { claim, join, member, server, owner, sql, count, userId } = await installation();
    const first = await claim();
    const second = await join(first, 'octocat', 'admin');
    await server('inviteMember', first, 'POST', { login: 'hubot', role: 'viewer' });
    const { sessionId, id: secondId } = (await member(second))!;
    const firstId = await userId(first);
    expect((await server('changeMemberRole', first, 'POST', { id: secondId, role: 'viewer' })).status).toBe(200);
    const state = async () => [
        await owner.settings(),
        await sql.exec('SELECT id, role FROM user ORDER BY id'),
        await sql.exec('SELECT github_id, role FROM invite'),
        await count('github_states'),
    ];
    const before = await state();

    expect(await owner.saveLimits(sessionId, { ...releaseLimits, concurrent: 9 })).toBe('not_admin');
    expect(await owner.changeRole(sessionId, secondId, 'admin')).toBe('not_admin');
    expect(await owner.removeMember(sessionId, firstId)).toBe('not_admin');
    expect(await owner.cancelInvite(sessionId, String(githubUsers.hubot.id))).toBe('not_admin');
    expect(await owner.invite(sessionId, 'hubot', 'admin')).toBe('not_admin');
    expect(await owner.createState(sessionId, 'register')).toBeNull();
    expect(await owner.installationUrl(sessionId)).toBeNull();
    expect(await owner.uninstallAs(sessionId)).toBeNull();
    expect(await state()).toEqual(before);
}, 60_000);

test('a personal app posts to the account settings and is stored as personal', async () => {
    const { base, claiming, sql, server } = await installation();
    const held = await claiming();
    const manifest = await (await server('startManifest', held, 'POST', { name: 'runner-personal' })).text();
    expect(manifest).toContain('https://github.com/settings/apps/new?state=');
    expect(manifest).not.toContain('/organizations/');

    await visit(base, `/github/created?code=personal-code&state=${stateIn(manifest)}`, held);
    expect(await sql.exec('SELECT owner, personal FROM app')).toEqual([{ owner: 'octocat', personal: 1 }]);

    const admin = (await authorize(base, 'octocat', held)).cookie!;
    expect(await (await server('getRegisteredApp', admin, 'GET')).text()).toContain('personal');
}, 60_000);
