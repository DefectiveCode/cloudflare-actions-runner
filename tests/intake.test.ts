import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import type { TestCoordinator } from './fixture';
import { installationId, repository, webhookSecret, workflowJob, workflowRun } from './payloads';
import { bundle, deliver as signedDelivery, start, storage } from './runtime';

let runtime: Miniflare;
let origin: URL;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        durableObjects: { COORDINATOR: { className: 'TestCoordinator', useSQLite: true } },
    });
    origin = await runtime.ready;
    const installation = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('installation') as unknown as TestCoordinator;
    await installation.install([repository.full_name]);
});
afterAll(() => runtime.dispose());

const query = async (sql: string) => (await storage(runtime, 'TestCoordinator')).exec(sql);
const jobs = () => query('SELECT * FROM jobs ORDER BY job_id, attempt');
const runs = () => query('SELECT * FROM runs ORDER BY run_id, attempt');
const jobRow = async (id: number) => (await jobs()).find((row) => row.job_id === id);
const journal = async () => (await query('SELECT id FROM deliveries ORDER BY id')).map((row) => row.id);

async function deliver(event: string, delivery: string, payload: object, secret?: string) {
    return (await signedDelivery(origin, event, delivery, { repository, installation: { id: installationId }, ...payload }, { secret })).status;
}

const job = (id: number, changes: Partial<typeof workflowJob> = {}) => ({ ...workflowJob, id, ...changes });
const running = { status: 'in_progress', started_at: '2026-11-30T03:57:47Z', runner_id: 4 };
const finished = { ...running, status: 'completed', conclusion: 'success', completed_at: '2026-11-30T03:57:53Z' };

test('signed job deliveries apply once and never move a job backwards', async () => {
    expect(await deliver('workflow_job', 'forged', { action: 'queued', workflow_job: job(1) }, 'wrong-secret')).toBe(401);
    expect(await jobs()).toEqual([]);
    await query("INSERT INTO deliveries (id, received_at) VALUES ('expired', 0)");

    const send = (delivery: string, changes: Partial<typeof workflowJob> = {}, id = 1) =>
        deliver('workflow_job', delivery, { action: changes.status ?? 'queued', workflow_job: job(id, changes) });
    expect(await send('waiting', { status: 'waiting' })).toBe(204);
    expect(await jobRow(1)).toMatchObject({ status: 'waiting', started_at: null });
    expect(await journal()).toEqual(['waiting']);

    await send('queued');
    const queued = {
        repo_id: repository.id,
        job_id: 1,
        attempt: 1,
        run_id: 42,
        name: 'Cloudflare runner proof',
        label: 'cloudflare=42/runner=2cpu-linux-x64',
        html_url: workflowJob.html_url,
        status: 'queued',
        conclusion: null,
        queued_at: Date.parse(workflowJob.created_at),
        started_at: null,
        completed_at: null,
        runner_id: null,
        queued_since: expect.any(Number),
        misses: 0,
        workflow_name: workflowJob.workflow_name,
        head_branch: workflowJob.head_branch,
        head_sha: workflowJob.head_sha,
    };
    await send('late-waiting', { status: 'waiting' });
    await send('queued', finished);
    expect(await jobRow(1)).toEqual(queued);

    await send('started', running);
    await send('late-queued');
    expect(await jobRow(1)).toEqual({ ...queued, status: 'in_progress', started_at: Date.parse(running.started_at), runner_id: 4 });

    await send('completed', finished);
    await send('late-started', running);
    await send('later-queued');
    expect(await jobRow(1)).toEqual({
        ...queued,
        status: 'completed',
        conclusion: 'success',
        started_at: Date.parse(finished.started_at),
        completed_at: Date.parse(finished.completed_at),
        runner_id: 4,
    });

    const canceled = { status: 'completed', conclusion: 'cancelled', started_at: null, completed_at: '2026-11-30T03:47:54Z' };
    await send('canceled', canceled, 5);
    await send('rerun', { run_attempt: 2 }, 6);
    expect(await jobRow(5)).toMatchObject({
        conclusion: 'cancelled',
        started_at: null,
        completed_at: Date.parse(canceled.completed_at),
        runner_id: null,
    });
    expect(await jobRow(6)).toMatchObject({ attempt: 2, run_id: 42, status: 'queued' });
    await send('rerun-started', running, 6);
    await send('rerun-canceled', canceled, 6);
    expect(await jobRow(6)).toMatchObject({ status: 'completed', runner_id: 4 });
});

test('only a raw, well-formed signed delivery is accepted, and other requests fall through to the dashboard', async () => {
    const payload = { action: 'queued', repository, installation: { id: installationId }, workflow_job: job(90) };
    const status = async (options: Parameters<typeof signedDelivery>[4], delivery = 'raw') =>
        (await signedDelivery(origin, 'workflow_job', delivery, payload, options)).status;
    expect(await status({ signedBody: JSON.stringify(payload) })).toBe(401);
    expect(await status({ signature: 'sha1=invalid' })).toBe(401);
    expect(await status({ signature: '' })).toBe(401);
    expect(await status({}, '')).toBe(400);
    const invalid = new Uint8Array([0x22, 0xff, 0x22]);
    expect(await status({ body: invalid, signedBody: invalid })).toBe(400);
    expect(await jobRow(90)).toBeUndefined();
    for (const [method, path] of [
        ['GET', '/github/webhook'],
        ['POST', '/github/created'],
        ['GET', '/'],
    ]) {
        const response = await fetch(new URL(path, origin), { method });
        expect([response.status, await response.text()]).toEqual([404, 'fallback']);
    }
});

test('jobs and runs from another installation, or with none, are acknowledged and not recorded', async () => {
    const before = await journal();
    for (const [index, installation] of [{ id: installationId + 1 }, undefined].entries()) {
        expect(await deliver('workflow_job', `foreign-job-${index}`, { action: 'queued', installation, workflow_job: job(91) })).toBe(204);
        expect(
            await deliver('workflow_run', `foreign-run-${index}`, { action: 'requested', installation, workflow_run: { ...workflowRun, id: 91 } })
        ).toBe(204);
    }
    expect(await jobRow(91)).toBeUndefined();
    expect((await runs()).filter((row) => row.run_id === 91)).toEqual([]);
    expect(await journal()).toEqual(before);
});

test('runs keep their title and pull request number, and fork runs have none', async () => {
    const send = (delivery: string, action: string, changes: object = {}) =>
        deliver('workflow_run', delivery, { action, workflow_run: { ...workflowRun, ...changes } });
    const untitled = { display_title: undefined, pull_requests: [] };
    expect(await send('run-requested', 'requested')).toBe(204);
    expect(await send('run-in-progress', 'in_progress', untitled)).toBe(204);
    await send('fork', 'requested', { id: 43, head_branch: 'patch-1', actor: { id: 1, login: 'contributor' }, pull_requests: [] });
    expect(await send('rerun-in-progress', 'in_progress', { ...untitled, run_attempt: 2 })).toBe(204);

    const row = {
        repo_id: repository.id,
        run_id: 42,
        attempt: 1,
        head_branch: workflowRun.head_branch,
        head_sha: workflowRun.head_sha,
        event: 'pull_request',
        actor: 'octocat',
        title: workflowRun.display_title!,
        workflow_path: workflowRun.path,
        pr_number: 2,
    };
    const rerun = { ...row, attempt: 2, title: null, pr_number: null };
    const fork = { ...row, run_id: 43, head_branch: 'patch-1', actor: 'contributor', pr_number: null };
    expect(await runs()).toEqual([row, rerun, fork]);

    await send('rerun-completed', 'completed', { run_attempt: 2 });
    expect(await runs()).toEqual([row, { ...rerun, title: row.title, pr_number: 2 }, fork]);
});

test('skipped jobs are not recorded, and stored ones are removed when the coordinator restarts', async () => {
    const before = await journal();
    const skipped = { status: 'completed', conclusion: 'skipped', completed_at: finished.completed_at };
    expect(await deliver('workflow_job', 'skipped', { action: 'completed', workflow_job: job(92, skipped) })).toBe(204);
    expect(await jobRow(92)).toBeUndefined();
    expect(await journal()).toEqual(before);

    const installation = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('skipped') as unknown as TestCoordinator;
    const rows = async (sql: string) => (await storage(runtime, 'TestCoordinator', 'skipped')).exec(sql);
    await installation.recordJob('success', repository, job(1, finished) as never);
    await installation.recordJob('stored', repository, job(2, finished) as never);
    await rows("UPDATE jobs SET conclusion = 'skipped' WHERE job_id = 2");
    await installation.recreate().catch(() => {});
    const restarted = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('skipped') as unknown as TestCoordinator;
    await restarted.idle();
    expect(await rows('SELECT job_id FROM jobs')).toEqual([{ job_id: 1 }]);
});

test('without a connected GitHub App jobs are recorded, nothing is launched and the tick waits', async () => {
    const installation = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('disconnected') as unknown as TestCoordinator;
    const rows = async (sql: string) => (await storage(runtime, 'TestCoordinator', 'disconnected')).exec(sql);
    await installation.recordJob('queued', repository, job(1) as never);
    await installation.makeTickDue();
    await installation.tick();
    expect(await rows('SELECT * FROM launches')).toEqual([]);
    expect(await rows('SELECT status, misses FROM jobs')).toEqual([{ status: 'queued', misses: 0 }]);
    expect(Number(await installation.armed())).toBeGreaterThan(Date.now() + 4 * 60_000);
});

test('backfill inserts missing jobs and only advances waiting ones, and unrelated jobs are neither stored nor journaled', async () => {
    await deliver('workflow_job', 'done', { action: 'completed', workflow_job: job(2, finished) });
    await deliver('workflow_job', 'held', { action: 'waiting', workflow_job: job(3, { status: 'waiting' }) });
    await deliver('workflow_job', 'busy', { action: 'in_progress', workflow_job: job(8, running) });
    const before = await journal();
    for (const [index, labels] of [['ubuntu-latest'], ['cloudflare=41/runner=2cpu-linux-x64'], ['self-hosted', ...workflowJob.labels]].entries()) {
        expect(await deliver('workflow_job', `other-${index}`, { action: 'queued', workflow_job: job(7, { labels }) })).toBe(204);
    }
    expect(await journal()).toEqual(before);

    const installation = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('installation') as unknown as TestCoordinator;
    await installation.backfill([
        { repository, jobs: [job(2), job(3), job(8), job(7, { labels: ['ubuntu-latest'] })] as never },
        { repository: { id: 99, full_name: 'DefectiveCode/other' }, jobs: [job(4, { run_attempt: 2 })] as never },
    ]);
    const rows = (await jobs()).filter((row) => [2, 3, 4, 7, 8].includes(Number(row.job_id)));
    expect(rows.map((row) => [row.repo_id, row.job_id, row.attempt, row.status])).toEqual([
        [repository.id, 2, 1, 'completed'],
        [repository.id, 3, 1, 'queued'],
        [99, 4, 2, 'queued'],
        [repository.id, 8, 1, 'in_progress'],
    ]);
});
