import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { appPermissions } from '../app/lib/github-app';
import { signedOutMessage } from '../app/lib/live/protocol';
import type { Team } from '../app/lib/team';
import { authorize, buildApp, call, claim, deploy } from './app';
import { fakeGitHub } from './github-api';
import { coordinator, listenLive, storage } from './runtime';

const github = fakeGitHub();
let clock = Date.now();
const nextDay = () => (clock += 25 * 60 * 60 * 1000);
let runtime: Miniflare;
let base: URL;
let admin: string;

const everything = {
    permissions: Object.fromEntries(appPermissions.map(({ permission, access }) => [permission, access])),
    events: ['workflow_job'],
};
const withoutMembers = { ...everything, permissions: { ...everything.permissions, members: undefined } };

const server = (name: string, method: 'GET' | 'POST', cookie: string, data?: unknown) => call(base, name, method, { Cookie: cookie }, data);
const team = async () => (await (await coordinator(runtime)).team()) as Team;
const roleOf = async (login: string) => (await team()).members.find(({ name }) => name === login)?.role;
const enable = (role: 'admin' | 'viewer') => server('saveMemberSignIn', 'POST', admin, { enabled: true, role });

beforeAll(async () => {
    await buildApp();
    runtime = deploy({ outboundService: (request: Request) => github.handle(request) });
    ({ base, cookie: admin } = await claim(runtime));
    const state = (await (await server('startInstallation', 'POST', admin)).text()).match(/state=([0-9a-f]{64})/)![1];
    await fetch(new URL(`/github/installed?installation_id=99&state=${state}`, base), { redirect: 'manual', headers: { Cookie: admin } });
}, 180_000);

beforeEach(async () => {
    github.state.requested = everything;
    github.state.granted = everything;
    github.state.organizationMembers = ['hubot'];
    github.state.membersDenied = false;
    github.state.beforeMembership = undefined;
    (await storage(runtime)).exec("UPDATE user SET role = 'admin' WHERE name = 'owner'");
    await server('saveMemberSignIn', 'POST', admin, { enabled: false, role: 'viewer' });
    (await storage(runtime)).exec("DELETE FROM user WHERE name <> 'owner'");
    (await storage(runtime)).exec('DELETE FROM invite');
});

afterAll(() => runtime.dispose());

test('a member of the organization signs in without an invite and gets the chosen role, and the setting starts off', async () => {
    expect((await team()).signIn).toEqual({ available: true, organization: 'DefectiveCode', enabled: false, role: 'viewer' });
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await enable('viewer')).toHaveProperty('status', 200);
    const member = await authorize(base, 'hubot');
    expect(member.cookie).toBeDefined();
    expect(await roleOf('hubot')).toBe('viewer');
    await server('removeTeamMember', 'POST', admin, { id: (await team()).members.find(({ name }) => name === 'hubot')!.id });
    await enable('admin');
    expect((await authorize(base, 'hubot')).cookie).toBeDefined();
    expect(await roleOf('hubot')).toBe('admin');
});

test('someone who is not a member, including an outside collaborator, and anyone when GitHub cannot say, is refused', async () => {
    await enable('viewer');
    github.state.organizationMembers = [];
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    github.state.organizationMembers = ['hubot'];
    github.state.membersDenied = true;
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBeUndefined();
    expect(github.calls.filter(({ call }) => call.includes('public_members'))).toEqual([]);
});

test('someone who leaves the organization loses access, and their sessions end, at their next sign-in', async () => {
    await enable('viewer');
    const first = (await authorize(base, 'hubot')).cookie!;
    expect(await roleOf('hubot')).toBe('viewer');
    github.state.organizationMembers = [];
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBeUndefined();
    expect(await (await server('getSnapshot', 'GET', first, { days: 7 })).text()).toContain('/sign-in');
});

test('the daily review removes members who left, ends their sessions, and keeps those who stayed', async () => {
    await enable('viewer');
    github.state.organizationMembers = ['hubot', 'octocat'];
    const leaving = (await authorize(base, 'hubot')).cookie!;
    const staying = (await authorize(base, 'octocat')).cookie!;
    github.state.organizationMembers = ['octocat'];
    const owner = await coordinator(runtime);
    const tomorrow = nextDay();
    expect(await owner.reviewMembers(tomorrow)).toBe(1);
    expect(await owner.reviewMembers(tomorrow)).toBe(0);
    expect([await roleOf('hubot'), await roleOf('octocat')]).toEqual([undefined, 'viewer']);
    expect(await (await server('getSnapshot', 'GET', leaving, { days: 7 })).text()).toContain('/sign-in');
    expect(await (await server('getSnapshot', 'GET', staying, { days: 7 })).text()).not.toContain('/sign-in');
});

test('invited people are unaffected by organization membership', async () => {
    await server('inviteMember', 'POST', admin, { login: 'octocat', role: 'viewer' });
    github.state.organizationMembers = [];
    const calls = github.calls.length;
    expect((await authorize(base, 'octocat')).cookie).toBeDefined();
    expect(github.calls.slice(calls).filter(({ call }) => call.includes('/members/'))).toEqual([]);
    expect(await roleOf('octocat')).toBe('viewer');
});

test('the setting cannot be turned on without the Members permission, and the check says what is missing', async () => {
    github.state.granted = withoutMembers;
    const refused = await enable('viewer');
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain('Members permission');
    expect((await team()).signIn.enabled).toBe(false);
    const access = await (await server('getAppAccess', 'GET', admin)).text();
    expect(access).toContain('Members');
});

test('a personal account has no organization, so the setting is unavailable', async () => {
    (await storage(runtime)).exec('UPDATE app SET personal = 1');
    expect((await team()).signIn.available).toBe(false);
    expect((await enable('viewer')).status).toBe(409);
    (await storage(runtime)).exec('UPDATE app SET personal = 0');
});

test('an admin hears that the team changed when someone is admitted this way', async () => {
    await enable('viewer');
    const heard: string[] = [];
    const socket = await listenLive(runtime, base, { Cookie: admin, Origin: base.origin }, (data) => heard.push(data));
    await authorize(base, 'hubot');
    for (let attempt = 0; attempt < 40 && !heard.some((message) => message.includes('"team"')); attempt++) await Bun.sleep(50);
    socket.close();
    expect(heard.some((message) => message.includes('"team"'))).toBe(true);
});

test('an auto-admitted member needs a confirmed membership at every sign-in, so an unconfirmed answer refuses and keeps the record', async () => {
    await enable('viewer');
    expect((await authorize(base, 'hubot')).cookie).toBeDefined();
    github.state.membersDenied = true;
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBe('viewer');
});

test('an auto-admitted last admin who left, or cannot be confirmed, is refused but not removed', async () => {
    await enable('admin');
    expect((await authorize(base, 'hubot')).cookie).toBeDefined();
    (await storage(runtime)).exec("UPDATE user SET role = 'viewer' WHERE name = 'owner'");
    github.state.organizationMembers = [];
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBe('admin');
    github.state.membersDenied = true;
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBe('admin');
});

test('the admission re-reads the setting and role when the account is created, so a setting turned off during the check refuses', async () => {
    await enable('viewer');
    github.state.beforeMembership = async () => {
        github.state.beforeMembership = undefined;
        await server('saveMemberSignIn', 'POST', admin, { enabled: false, role: 'viewer' });
    };
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBeUndefined();
    await enable('viewer');
    github.state.beforeMembership = async () => {
        github.state.beforeMembership = undefined;
        await enable('admin');
    };
    expect((await authorize(base, 'hubot')).cookie).toBeDefined();
    expect(await roleOf('hubot')).toBe('admin');
});

test('the daily review checks the current GitHub login of the linked account, and keeps the stored name current', async () => {
    await enable('viewer');
    await authorize(base, 'hubot');
    (await storage(runtime)).exec("UPDATE user SET name = 'hubot-old' WHERE name = 'hubot'");
    const owner = await coordinator(runtime);
    const tomorrow = nextDay();
    expect(await owner.reviewMembers(tomorrow)).toBe(0);
    expect(await roleOf('hubot')).toBe('viewer');
    expect(await roleOf('hubot-old')).toBeUndefined();
    github.state.organizationMembers = [];
    expect(await owner.reviewMembers(nextDay())).toBe(1);
    expect(await roleOf('hubot')).toBeUndefined();
});

const total = async (table: string, where = '1') =>
    ((await (await storage(runtime)).exec(`SELECT COUNT(*) AS total FROM ${table} WHERE ${where}`)) as { total: number }[])[0].total;

test('a refused sign-in leaves no user, account or session behind', async () => {
    github.state.organizationMembers = [];
    await enable('viewer');
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await total('user', "name = 'hubot'")).toBe(0);
    expect(await total('account', "account_id = '480938'")).toBe(0);
    expect(await total('session', "user_id NOT IN (SELECT id FROM user WHERE name = 'owner')")).toBe(0);
});

test('a departed member is removed only if that same user is still auto-admitted when the check returns', async () => {
    await enable('viewer');
    expect((await authorize(base, 'hubot')).cookie).toBeDefined();
    github.state.beforeMembership = async () => {
        github.state.beforeMembership = undefined;
        github.state.organizationMembers = [];
        await (await storage(runtime)).exec("UPDATE user SET auto_admitted = 0 WHERE name = 'hubot'");
    };
    expect((await authorize(base, 'hubot')).cookie).toBeUndefined();
    expect(await roleOf('hubot')).toBe('viewer');
});

test('the daily review deletes the removed member’s sessions and ends their live connection', async () => {
    await enable('viewer');
    github.state.organizationMembers = ['hubot'];
    const leaving = (await authorize(base, 'hubot')).cookie!;
    const heard: string[] = [];
    await listenLive(runtime, base, { Cookie: leaving, Origin: base.origin }, (data) => heard.push(data));
    const id = (await team()).members.find(({ name }) => name === 'hubot')!.id;
    expect(await total('session', `user_id = '${id}'`)).toBe(1);
    github.state.organizationMembers = [];
    expect(await (await coordinator(runtime)).reviewMembers(nextDay())).toBe(1);
    expect(await roleOf('hubot')).toBeUndefined();
    expect(await total('session', `user_id = '${id}'`)).toBe(0);
    for (let attempt = 0; attempt < 40 && !heard.includes(signedOutMessage); attempt++) await Bun.sleep(50);
    expect(heard).toContain(signedOutMessage);
});
