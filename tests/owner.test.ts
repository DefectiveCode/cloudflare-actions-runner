import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Coordinator, SignedIn } from '../app/server/coordinator';

const config = Bun.JSONC.parse(await Bun.file('wrangler.jsonc').text()) as { compatibility_date: string; compatibility_flags: string[] };
const password = 'correct horse battery';
const refused = { error: 'refused' } as const;
const limited = { error: 'limited' } as const;
let script: string;
let storage: string;
let runtime: Miniflare;

function options(bindings: Record<string, unknown> = {}) {
    return convertV4MiniflareOptions({
        modules: true,
        script,
        cf: false,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        bindings: { CF_VERSION_METADATA: { id: 'first' }, ...bindings },
        durableObjects: { COORDINATOR: { className: 'Coordinator', useSQLite: true } },
        resourcePersistencePath: storage,
    });
}

async function redeploy(bindings: Record<string, unknown>) {
    await runtime.dispose();
    runtime = new Miniflare(options(bindings));
}

async function coordinator(name: string) {
    const namespace = await runtime.getDurableObjectNamespace('COORDINATOR');
    return namespace.getByName(name) as unknown as Coordinator;
}

const token = (result: SignedIn) => (result as { token: string }).token;

async function claimed(name: string) {
    const owner = await coordinator(name);
    const session = token(await owner.claim((await owner.setupCode())!, password, 'owner'));
    return { owner, session };
}

beforeAll(async () => {
    const build = await Bun.build({ entrypoints: ['tests/fixture.ts'], external: ['cloudflare:workers'] });
    script = await build.outputs[0].text();
    storage = await mkdtemp(`${tmpdir()}/coordinator-`);
    runtime = new Miniflare(options());
});
afterAll(async () => {
    await runtime.dispose();
    await rm(storage, { recursive: true, force: true });
});

test('the setup code claims the installation exactly once', async () => {
    const owner = await coordinator('claim');
    const code = (await owner.setupCode())!;
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){2}$/);
    expect(await owner.setupCode()).toBe(code);
    const results = await Promise.all([owner.claim(code.toLowerCase(), password, 'first'), owner.claim(code, password, 'second')]);
    expect(results.filter((result) => 'token' in result)).toHaveLength(1);
    expect(await owner.session(token(results.find((result) => 'token' in result)!))).toBe(true);
    expect(await owner.claim(code, password, 'third')).toEqual(refused);
    expect(await owner.setupCode()).toBeNull();
});

test('wrong setup codes are refused and limited per client', async () => {
    const owner = await coordinator('wrong-code');
    const code = (await owner.setupCode())!;
    for (let attempt = 0; attempt < 5; attempt++) expect(await owner.claim('AAAA-AAAA-AAAA', password, 'guesser')).toEqual(refused);
    expect(await owner.claim(code, password, 'guesser')).toEqual(limited);
    expect(await owner.claim(code, password, 'owner')).toHaveProperty('token');
});

test('sign-in accepts the password, limits failures and sign-out revokes the session', async () => {
    const { owner } = await claimed('sign-in');
    const session = token(await owner.signIn(password, 'owner'));
    expect(await owner.session(session)).toBe(true);
    expect(await owner.session('forged')).toBe(false);
    await owner.signOut(session);
    expect(await owner.session(session)).toBe(false);
    const guesses = await Promise.all(Array.from({ length: 8 }, () => owner.signIn('wrong password here', 'guesser')));
    expect(guesses.filter((result) => 'error' in result && result.error === 'refused')).toHaveLength(5);
    expect(guesses.filter((result) => 'error' in result && result.error === 'limited')).toHaveLength(3);
    expect(await owner.signIn(password, 'guesser')).toEqual(limited);
    expect(await owner.signIn(password, 'owner')).toHaveProperty('token');
});

test('RESET_OWNER clears the owner and sessions once per deployed version', async () => {
    const { session } = await claimed('reset');
    await redeploy({ RESET_OWNER: 'true' });
    let owner = await coordinator('reset');
    expect(await owner.session(session)).toBe(false);
    expect(await owner.signIn(password, 'owner')).toEqual(refused);
    const replacement = token(await owner.claim((await owner.setupCode())!, password, 'owner'));

    await redeploy({ RESET_OWNER: 'true', RESTARTED: 'same version' });
    owner = await coordinator('reset');
    expect(await owner.session(replacement)).toBe(true);
    expect(await owner.setupCode()).toBeNull();

    await redeploy({ RESET_OWNER: 'true', CF_VERSION_METADATA: { id: 'second' } });
    owner = await coordinator('reset');
    expect(await owner.session(replacement)).toBe(false);
    expect(await owner.setupCode()).not.toBeNull();
});
