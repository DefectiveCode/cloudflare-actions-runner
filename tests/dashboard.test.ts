import { afterAll, beforeAll, expect, test } from 'bun:test';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Coordinator } from '../app/server/coordinator';

const config = Bun.JSONC.parse(await Bun.file('wrangler.jsonc').text()) as { compatibility_date: string; compatibility_flags: string[] };
const functions: Record<string, string> = {};
let runtime: Miniflare;
let origin: URL;
let cookie: string;

beforeAll(async () => {
    const build = Bun.spawn(['bun', 'run', '--bun', 'vite', 'build'], { stdout: 'ignore', stderr: 'ignore' });
    expect(await build.exited).toBe(0);
    for await (const file of new Bun.Glob('dist/server/assets/worker-entry-*.js').scan()) {
        for (const [, id, name] of (await Bun.file(file).text()).matchAll(/"([0-9a-f]{64})": \{\s+functionName: "(\w+)_createServerFn_handler"/g)) {
            functions[name] = id;
        }
    }
    const bundle = await Bun.build({ entrypoints: ['dist/server/index.js'], target: 'node', external: ['cloudflare:*'] });
    runtime = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            script: await bundle.outputs[0].text(),
            cf: false,
            compatibilityDate: config.compatibility_date,
            compatibilityFlags: config.compatibility_flags,
            bindings: { CF_VERSION_METADATA: { id: 'first' } },
            durableObjects: {
                COORDINATOR: { className: 'Coordinator', useSQLite: true },
                RUNNER_PROOF: { className: 'RunnerProof', useSQLite: true },
            },
        })
    );
    origin = await runtime.ready;
    const owner = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('installation') as unknown as Coordinator;
    const result = await owner.claim((await owner.setupCode())!, 'correct horse battery', 'owner');
    cookie = `runner_session=${(result as { token: string }).token}`;
}, 60_000);
afterAll(() => runtime.dispose());

function call(name: string, method: 'GET' | 'POST', headers: Record<string, string>) {
    return fetch(new URL(`/_serverFn/${functions[name]}`, origin), {
        method,
        redirect: 'manual',
        headers: { 'x-tsr-serverFn': 'true', Origin: origin.origin, ...headers },
    });
}

test('signed-out pages and server functions are sent to sign-in', async () => {
    for (const path of ['/', '/setup', '/deploy']) {
        const response = await fetch(new URL(path, origin), { redirect: 'manual', headers: { Cookie: 'runner_session=forged' } });
        expect([path, response.status, response.headers.get('Location')]).toEqual([path, 307, '/sign-in']);
    }
    const read = await (await call('getSnapshot', 'GET', {})).text();
    expect(read).toContain('/sign-in');
    expect(read).not.toContain('acme-labs');
    expect(await (await call('getSnapshot', 'GET', { Cookie: cookie })).text()).toContain('acme-labs');
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: cookie } })).status).toBe(200);
});

test('a mutation from a foreign origin is refused and changes nothing', async () => {
    expect((await call('signOut', 'POST', { Cookie: cookie, Origin: 'https://attacker.example' })).status).toBe(403);
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: cookie } })).status).toBe(200);
    const signedOut = await call('signOut', 'POST', { Cookie: cookie });
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.get('Set-Cookie')).toContain('runner_session=;');
    expect((await fetch(new URL('/', origin), { redirect: 'manual', headers: { Cookie: cookie } })).status).toBe(307);
});
