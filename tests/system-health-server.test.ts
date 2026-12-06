import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { authorize, buildApp, call, claim, deploy } from './app';
import { fakeGitHub } from './github-api';

const github = fakeGitHub();
let runtime: Miniflare;
let base: URL;
let admin: string;
let viewer: string;

const server = (name: string, method: 'GET' | 'POST', cookie: string, data?: unknown) => call(base, name, method, { Cookie: cookie }, data);

beforeAll(async () => {
    await buildApp();
    runtime = deploy({ outboundService: (request: Request) => github.handle(request) });
    ({ base, cookie: admin } = await claim(runtime));
    await server('inviteMember', 'POST', admin, { login: 'hubot', role: 'viewer' });
    viewer = (await authorize(base, 'hubot')).cookie!;
}, 180_000);

afterAll(() => runtime.dispose());

test('delivery failures and the last email send reach admins only, never a viewer’s snapshot or email settings', async () => {
    const snapshot = await (await server('getSnapshot', 'GET', viewer, { days: 7 })).text();
    expect(snapshot).not.toContain('failedDeliveries');
    expect(await (await server('getEmailSettings', 'GET', viewer)).text()).not.toContain('lastSentAt');
    expect(await (await server('getEmailSettings', 'GET', admin)).text()).not.toContain('lastSentAt');
    expect((await server('getSystemHealth', 'GET', viewer)).status).toBe(403);
    const projection = await (await server('getSystemHealth', 'GET', admin)).text();
    expect(projection).toContain('failedDeliveries');
    expect(projection).toContain('lastEmailSentAt');
});
