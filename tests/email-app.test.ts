import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { buildApp, call, claim, deploy, visit } from './app';
import { storage } from './runtime';

const runtimes: Miniflare[] = [];

beforeAll(buildApp, 180_000);

afterAll(() => Promise.all(runtimes.map((runtime) => runtime.dispose())));

test('the built Worker enables email through the send binding and splits personal from installation settings', async () => {
    const runtime = deploy({ email: { send_email: [{ name: 'EMAIL' }] } });
    runtimes.push(runtime);
    const { owner, base, cookie } = await claim(runtime);
    const sql = await storage(runtime);

    expect((await visit(base, '/settings/email/preview?type=weekly', cookie))[0]).toBe(404);

    const post = async (name: string, data?: unknown) => (await call(base, name, 'POST', { Cookie: cookie }, data)).status;
    const saved = async () => (await owner.emailSettings((await owner.member(cookie, base.origin))!.id)).domain;
    for (const domain of ['reports@runners.example', 'runners', 'runners.example.', '192.168.1.1', 'https://runners.example']) {
        const answer = await call(base, 'saveEmailSender', 'POST', { Cookie: cookie }, { domain, timeZone: 'UTC' });
        expect([domain, (await answer.text()).includes('Enter a domain'), await saved()]).toEqual([domain, true, null]);
    }
    expect(await post('saveEmailSender', { domain: ' Runners.Example ', timeZone: 'UTC' })).toBe(200);

    expect(await post('saveReportAddress', { address: 'owner@example.com' })).toBe(200);
    expect(await post('sendTestEmail')).toBe(200);
    expect(await owner.emailSettings((await owner.member(cookie, base.origin))!.id)).toMatchObject({ enabled: true, domain: 'runners.example' });

    const settingsPage = async (path: string) => {
        const [status, location, html] = await visit(base, path, cookie);
        return [status, location, html.includes('href="/settings/installation"'), html.includes('Email setup'), html.includes('Time zone')];
    };
    expect(await settingsPage('/settings')).toEqual([200, null, true, false, true]);
    expect(await settingsPage('/settings/installation')).toEqual([200, null, true, true, false]);
    const [limitsStatus, , limitsHtml] = await visit(base, '/settings/limits', cookie);
    expect(limitsStatus).toBe(200);
    for (const field of ['id="limit-concurrent"', 'id="limit-forks"', 'id="spendingCap"', 'aria-label="About Monthly spending cap (USD)"']) {
        expect(limitsHtml).toContain(field);
    }
    const settingsTabs = ['/settings', '/settings/limits', '/settings/team', '/settings/health', '/settings/installation'];
    for (const current of settingsTabs) {
        const [, , html] = await visit(base, current, cookie);
        const tabs = [...html.match(/<nav aria-label="Settings".*?<\/nav>/s)![0].matchAll(/<a\s[^>]*>/g)].map(([tag]) => [
            /href="([^"]*)"/.exec(tag)![1],
            tag.includes('aria-current="page"'),
            /class="[^"]*\bbg-primary\b/.test(tag),
        ]);
        expect(tabs).toEqual(settingsTabs.map((href) => [href, href === current, href === current]));
    }
    await sql.exec("UPDATE user SET role = 'viewer'");
    expect(await settingsPage('/settings')).toEqual([200, null, false, false, true]);
    for (const path of ['/settings/limits', '/settings/installation']) {
        expect((await visit(base, path, cookie)).slice(0, 2)).toEqual([307, '/']);
    }
    await sql.exec("UPDATE user SET role = 'admin'");

    const oneClick = (token: string) =>
        fetch(new URL(`/email/unsubscribe?token=${token}`, base), { method: 'POST', body: 'List-Unsubscribe=One-Click' });
    expect((await oneClick('forged')).status).toBe(400);
    const [status, , page] = await visit(base, '/email/verify?token=forged');
    expect([status, page.includes('This link does not work')]).toEqual([400, true]);
}, 120_000);

test('behind Access the email links and logo stay public and nothing else does', async () => {
    const runtime = deploy({ bindings: { ACCESS_AUD: 'audience', ACCESS_TEAM_DOMAIN: 'https://runner-test.cloudflareaccess.com' } });
    runtimes.push(runtime);
    const base = await runtime.ready;
    const answer = async (path: string, method = 'GET') => (await fetch(new URL(path, base), { method })).status;
    const logo = await fetch(new URL('/email/mark.png', base));

    expect([logo.status, logo.headers.get('Content-Type')]).toEqual([200, 'image/png']);
    for (const path of ['/email/verify?token=forged', '/email/unsubscribe?token=forged']) {
        expect([path, await answer(path), await answer(path, 'POST')]).toEqual([path, 400, 400]);
    }
    for (const path of ['/', '/defective-code-mark.png', '/email/other']) {
        expect([path, await answer(path)]).toEqual([path, 403]);
    }
}, 60_000);
