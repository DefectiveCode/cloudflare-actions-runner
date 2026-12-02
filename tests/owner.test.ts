import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Miniflare } from 'miniflare';
import type { SignedIn } from '../app/server/coordinator';
import { bundle, claim, coordinator, password, start } from './runtime';

const refused = { error: 'refused' } as const;
const limited = { error: 'limited' } as const;
let script: string;
let storage: string;
let runtime: Miniflare;

function deploy(bindings: Record<string, unknown> = {}) {
    return start(script, {
        bindings: { CF_VERSION_METADATA: { id: 'first' }, ...bindings },
        durableObjects: { COORDINATOR: { className: 'Coordinator', useSQLite: true } },
        resourcePersistencePath: storage,
    });
}

async function redeploy(bindings: Record<string, unknown>) {
    await runtime.dispose();
    runtime = deploy(bindings);
}

const reset = (id: string) => redeploy({ RESET_OWNER: 'true', CF_VERSION_METADATA: { id } });

const token = (result: SignedIn) => (result as { token: string }).token;

beforeAll(async () => {
    script = await bundle('tests/fixture.ts');
    storage = await mkdtemp(`${tmpdir()}/coordinator-`);
    runtime = deploy();
});
afterAll(async () => {
    await runtime.dispose();
    await rm(storage, { recursive: true, force: true });
});

test('the setup code claims the installation exactly once', async () => {
    const owner = await coordinator(runtime, 'claim');
    const code = (await owner.issueSetupCode()).code!;
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){2}$/);
    expect(await owner.issueSetupCode()).toEqual({ claimed: false, code: null });
    const results = await Promise.all([owner.claim(code.toLowerCase(), password, 'first'), owner.claim(code, password, 'second')]);
    expect(results.filter((result) => 'token' in result)).toHaveLength(1);
    expect(await owner.session(token(results.find((result) => 'token' in result)!))).toBe(true);
    expect(await owner.claim(code, password, 'third')).toEqual(refused);
    expect(await owner.issueSetupCode()).toEqual({ claimed: true, code: null });
});

test('wrong setup codes are refused and limited per client', async () => {
    const owner = await coordinator(runtime, 'wrong-code');
    const code = (await owner.issueSetupCode()).code!;
    for (let attempt = 0; attempt < 5; attempt++) expect(await owner.claim('AAAA-AAAA-AAAA', password, 'guesser')).toEqual(refused);
    expect(await owner.claim(code, password, 'guesser')).toEqual(limited);
    expect(await owner.claim(code, password, 'owner')).toHaveProperty('token');
});

test('sign-in accepts the password, limits failures and sign-out revokes the session', async () => {
    const { owner } = await claim(runtime, 'sign-in');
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
    const { token: session } = await claim(runtime, 'reset');
    await reset('first');
    let owner = await coordinator(runtime, 'reset');
    expect(await owner.session(session)).toBe(false);
    expect(await owner.signIn(password, 'owner')).toEqual(refused);
    const { token: replacement } = await claim(runtime, 'reset');

    await redeploy({ RESET_OWNER: 'true', RESTARTED: 'same version' });
    owner = await coordinator(runtime, 'reset');
    expect(await owner.session(replacement)).toBe(true);
    expect(await owner.issueSetupCode()).toEqual({ claimed: true, code: null });

    await reset('second');
    owner = await coordinator(runtime, 'reset');
    expect(await owner.session(replacement)).toBe(false);
    expect((await owner.issueSetupCode()).code).not.toBeNull();
});

test('rolling back to an already reset version keeps the current owner', async () => {
    await reset('a');
    await claim(runtime, 'rollback');
    await reset('b');
    const { token: session } = await claim(runtime, 'rollback');
    await reset('a');
    const owner = await coordinator(runtime, 'rollback');
    expect(await owner.session(session)).toBe(true);
    expect(await owner.issueSetupCode()).toEqual({ claimed: true, code: null });
});
