import { afterEach, beforeAll, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import config from '../wrangler.json';
import type { RunnerProof } from '../src';

const bindings = { WEBHOOK_SECRET: 'test-webhook', STATUS_TOKEN: 'test-status', EXPECTED_JOB_ID: '24', JIT_CONFIG: 'test-jit' };
const job = {
    id: 24,
    run_id: 42,
    name: 'Cloudflare runner proof',
    head_branch: 'feat/runner-live-proof',
    status: 'queued',
    labels: ['cloudflare=42/runner=2cpu-linux-x64'],
};
const queued = { action: 'queued', repository: { full_name: 'DefectiveCode/cloudflare-actions-runner', private: true }, workflow_job: job };
let script: string;
let runtime: Miniflare;
let origin: URL;

beforeAll(async () => {
    const build = await Bun.build({ entrypoints: ['tests/fixture.ts'], external: ['cloudflare:workers'] });
    script = await build.outputs[0].text();
});
afterEach(async () => runtime.dispose());

async function setup(overrides: Partial<typeof bindings> = {}) {
    const durableObject = { className: 'TestRunner', useSQLite: true };
    runtime = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            script,
            cf: false,
            compatibilityDate: config.compatibility_date,
            bindings: { ...bindings, ...overrides },
            durableObjects: { RUNNER_PROOF: durableObject, TEST_RUNNER: durableObject },
        })
    );
    origin = await runtime.ready;
}

function deliver(payload: unknown = queued, options: { signedBody?: string; signature?: string; event?: string } = {}) {
    const body = JSON.stringify(payload, null, 2);
    const signature = createHmac('sha256', bindings.WEBHOOK_SECRET)
        .update(options.signedBody ?? body)
        .digest('hex');
    return fetch(new URL('/github/webhook', origin), {
        method: 'POST',
        body,
        headers: {
            'X-GitHub-Event': options.event ?? 'workflow_job',
            'X-Hub-Signature-256': options.signature ?? `sha256=${signature}`,
        },
    });
}

function status(token = bindings.STATUS_TOKEN) {
    return fetch(new URL('/status', origin), { headers: { Authorization: `Bearer ${token}` } });
}

test('validates the raw delivery bytes and the SHA-256 signature prefix', async () => {
    await setup();
    expect((await deliver(queued, { signedBody: JSON.stringify(queued) })).status).toBe(401);
    expect((await deliver(queued, { signature: 'sha1=invalid' })).status).toBe(401);
    expect((await deliver(queued, { signature: '' })).status).toBe(401);
    expect(await (await status()).json()).toEqual({ jobId: null, startedAt: null, state: 'stopped' });
});

test('ignores other deliveries, repositories, branches, jobs and label sets', async () => {
    await setup();
    expect((await deliver(queued, { event: 'ping' })).status).toBe(204);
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
        expect((await deliver(payload)).status).toBe(204);
    }
    expect(await (await status()).json()).toEqual({ jobId: null, startedAt: null, state: 'stopped' });
});

test.each(['JIT_CONFIG', 'EXPECTED_JOB_ID'])('waits when %s is not staged', async (key) => {
    await setup({ [key]: '' });
    expect((await deliver()).status).toBe(204);
    expect(await (await status()).json()).toEqual({ jobId: null, startedAt: null, state: 'stopped' });
});

test('uses independent, fail-closed secrets for status and webhook', async () => {
    await setup({ WEBHOOK_SECRET: '', STATUS_TOKEN: '' });
    expect((await deliver()).status).toBe(401);
    expect((await status('undefined')).status).toBe(401);
    expect((await status('')).status).toBe(401);
});

test('concurrent redelivery starts once; status and alarm never restart it', async () => {
    await setup();
    expect((await status(bindings.WEBHOOK_SECRET)).status).toBe(401);
    expect((await status('test-statuZ')).status).toBe(401);
    const responses = await Promise.all([deliver(), deliver()]);
    expect(responses.map((res) => res.status)).toEqual([204, 204]);
    const result = (await (await status()).json()) as Awaited<ReturnType<RunnerProof['status']>>;
    expect(result).toEqual({ jobId: '24', startedAt: expect.any(Number), state: 'running' });
    const evidence = () => fetch(new URL('/test/evidence', origin)).then((res) => res.json());
    const recorded = {
        starts: [{ env: { JIT_CONFIG: bindings.JIT_CONFIG }, enableInternet: true }],
        deadline: result.startedAt! + 600_000,
    };
    expect(await evidence()).toEqual(recorded);
    expect((await fetch(new URL('/test/expire', origin))).status).toBe(204);
    expect((await deliver()).status).toBe(204);
    expect(await (await status()).json()).toEqual({ ...result, state: 'stopped' });
    expect(await evidence()).toEqual(recorded);
});

test('startup failure consumes the attempt', async () => {
    await setup({ JIT_CONFIG: 'test-start-failure' });
    expect((await deliver()).status).toBe(500);
    expect((await deliver()).status).toBe(204);
    expect(await (await status()).json()).toEqual({ jobId: '24', startedAt: expect.any(Number), state: 'stopped' });
});
