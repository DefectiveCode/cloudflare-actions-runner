import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { returnPath } from '../app/lib/session';
import { buildApp, claim, deploy, startGitHubSignIn, visit } from './app';

let runtime: Miniflare;
let base: URL;

beforeAll(async () => {
    await buildApp();
    runtime = deploy();
    ({ base } = await claim(runtime));
}, 180_000);
afterAll(() => runtime.dispose());

test('a signed-out visit to a run comes back to it after GitHub sign-in', async () => {
    const wanted = '/runs/17273051/42?job=7';
    const [status, location] = await visit(base, wanted);
    expect(status).toBe(307);
    const signIn = new URL(location!, base);
    expect([signIn.pathname, signIn.searchParams.get('redirect')]).toEqual(['/sign-in', wanted]);
    expect((await visit(base, `${signIn.pathname}${signIn.search}`))[0]).toBe(200);
    const { finish } = await startGitHubSignIn(base, 'owner', undefined, returnPath(signIn.searchParams.get('redirect')!));
    const returned = await finish();
    expect(returned.cookie).toBeDefined();
    expect(returned.location).toBe(wanted);
    expect((await visit(base, wanted, returned.cookie))[0]).toBe(200);
}, 60_000);

test('only a path on this site is ever returned to', () => {
    expect(returnPath('/team')).toBe('/team');
    for (const foreign of [
        'https://evil.example/',
        '//evil.example',
        '/\\evil.example',
        '/\t/evil.example',
        '/.//evil.example',
        'javascript:alert(1)',
        '//[',
        '/\\\\[',
        'team',
        '',
    ]) {
        expect([foreign, returnPath(foreign)]).toEqual([foreign, undefined]);
    }
});
