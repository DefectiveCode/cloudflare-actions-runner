import { afterEach, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { RunnerProof } from '../app/server/runner';
import { repository, workflowJob as job } from './payloads';
import { bundle, deliver, storage, webhookSecret } from './runtime';

const bindings = { WEBHOOK_SECRET: webhookSecret, STATUS_TOKEN: 'test-status', EXPECTED_JOB_ID: '24', JIT_CONFIG: 'test-jit' };
const queued = { action: 'queued', repository, workflow_job: job };
const unclaimed = { stagedJobId: '24', jobId: null, startedAt: null, state: 'stopped', lifecycle: null };
const config = Bun.JSONC.parse(await Bun.file('wrangler.jsonc').text()) as { compatibility_date: string; compatibility_flags: string[] };
let script: string;
let runtime: Miniflare | undefined;
let origin: URL;

beforeAll(async () => {
    script = await bundle('tests/fixture.ts');
});
afterEach(async () => {
    await runtime?.dispose();
    runtime = undefined;
});

async function setup(overrides: Partial<typeof bindings> = {}) {
    const durableObject = { className: 'TestRunner', useSQLite: true };
    const options = convertV4MiniflareOptions({
        modules: true,
        script,
        cf: false,
        unsafeInspectDurableObjects: true,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        bindings: { ...bindings, ...overrides },
        durableObjects: {
            RUNNER_PROOF: durableObject,
            TEST_RUNNER: durableObject,
            COORDINATOR: { className: 'Coordinator', useSQLite: true },
        },
    });
    await runtime?.dispose();
    runtime = new Miniflare(options);
    origin = await runtime.ready;
}

function send(payload: unknown = queued, options: Parameters<typeof deliver>[4] & { event?: string; delivery?: string } = {}) {
    return deliver(origin, options.event ?? 'workflow_job', options.delivery ?? randomUUID(), payload, options);
}

function status(token = bindings.STATUS_TOKEN) {
    return fetch(new URL('/status', origin), { headers: { Authorization: `Bearer ${token}` } });
}

test('validates raw signatures and requires an independent status token', async () => {
    await setup();
    expect((await send(queued, { signedBody: JSON.stringify(queued) })).status).toBe(401);
    expect((await send(queued, { signature: 'sha1=invalid' })).status).toBe(401);
    expect((await send(queued, { signature: '' })).status).toBe(401);
    expect((await send(queued, { delivery: '' })).status).toBe(400);
    const invalid = new Uint8Array([0x22, 0xff, 0x22]);
    expect((await send(queued, { body: invalid, signedBody: invalid })).status).toBe(400);
    expect(await (await status()).json()).toEqual(unclaimed);
    expect((await status(bindings.WEBHOOK_SECRET)).status).toBe(401);
    expect((await status('test-statuZ')).status).toBe(401);
    await setup({ WEBHOOK_SECRET: '', STATUS_TOKEN: '' });
    expect((await send()).status).toBe(401);
    expect((await status('undefined')).status).toBe(401);
    expect((await status('')).status).toBe(401);
});

test('other methods and paths fall through to the dashboard handler', async () => {
    await setup();
    for (const [method, path] of [
        ['GET', '/github/webhook'],
        ['POST', '/status'],
        ['GET', '/'],
    ]) {
        const response = await fetch(new URL(path, origin), { method, headers: { Authorization: `Bearer ${bindings.STATUS_TOKEN}` } });
        expect(response.status).toBe(404);
        expect(await response.text()).toBe('fallback');
    }
});

test('ignores other deliveries, repositories, branches, jobs and label sets', async () => {
    await setup();
    expect((await send(queued, { event: 'ping' })).status).toBe(204);
    for (const payload of [
        { ...queued, action: 'completed' },
        { ...queued, repository: { ...queued.repository, private: false } },
        { ...queued, repository: { ...queued.repository, full_name: 'other/repo' } },
        ...[
            { status: 'waiting' },
            { head_branch: 'main' },
            { name: 'Different job' },
            { id: 25 },
            { run_id: 43 },
            { labels: ['self-hosted', ...job.labels] },
            { labels: ['cloudflare=42/runner=other'] },
        ].map((override) => ({ ...queued, workflow_job: { ...job, ...override } })),
    ]) {
        expect((await send(payload)).status).toBe(204);
    }
    expect(await (await status()).json()).toEqual(unclaimed);
});

test('exposes the staged numeric ID only when the object has both bindings', async () => {
    for (const partial of [{ JIT_CONFIG: '' }, { EXPECTED_JOB_ID: '' }, { EXPECTED_JOB_ID: bindings.JIT_CONFIG }]) {
        await setup(partial);
        expect((await send()).status).toBe(204);
        expect(await (await status()).json()).toEqual({ ...unclaimed, stagedJobId: null });
    }
    await setup();
    expect(await (await status()).json()).toEqual(unclaimed);
});

test('concurrent redelivery starts once; status and alarm never restart it', async () => {
    await setup();
    const responses = await Promise.all([send(), send()]);
    expect(responses.map((res) => res.status)).toEqual([204, 204]);
    const result = (await (await status()).json()) as Awaited<ReturnType<RunnerProof['status']>>;
    expect(result).toEqual({ stagedJobId: '24', jobId: '24', startedAt: expect.any(Number), state: 'running', lifecycle: 'start-accepted' });
    const evidence = () => fetch(new URL('/test/evidence', origin)).then((res) => res.json());
    const recorded = {
        starts: [{ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: bindings.JIT_CONFIG }, enableInternet: true }],
        deadline: result.startedAt! + 600_000,
    };
    expect(await evidence()).toEqual(recorded);
    expect((await fetch(new URL('/test/expire', origin))).status).toBe(204);
    expect((await send()).status).toBe(204);
    expect(await (await status()).json()).toEqual({ ...result, state: 'stopped', lifecycle: 'alarm-destroyed' });
    expect(await evidence()).toEqual(recorded);
});

test('a proof job starts even when recording it fails', async () => {
    await setup();
    await (await storage(runtime!)).exec('DROP TABLE jobs');
    expect((await send()).status).toBe(500);
    expect(await (await status()).json()).toMatchObject({ jobId: '24', lifecycle: 'start-accepted' });
});

test('startup failure consumes the attempt', async () => {
    await setup({ JIT_CONFIG: 'test-start-failure' });
    const failure = await send();
    expect(failure.status).toBe(500);
    expect(await failure.text()).not.toContain('Sensitive start error fixture');
    expect((await send()).status).toBe(204);
    expect((await fetch(new URL('/test/expire', origin))).status).toBe(204);
    expect(await (await status()).json()).toEqual({
        stagedJobId: '24',
        jobId: '24',
        startedAt: expect.any(Number),
        state: 'stopped',
        lifecycle: 'start-error',
    });
});

test.each([
    ['test-exit', 'exit-observed'],
    ['test-early-exit', 'exit-observed'],
    ['test-monitor-error', 'monitor-error'],
])('records %s separately from an alarm without exposing monitor details', async (jit, lifecycle) => {
    await setup({ JIT_CONFIG: jit });
    expect((await send()).status).toBe(204);
    expect((await fetch(new URL('/test/expire', origin))).status).toBe(204);
    expect(await (await status()).json()).toEqual({ stagedJobId: '24', jobId: '24', startedAt: expect.any(Number), state: 'stopped', lifecycle });
});
