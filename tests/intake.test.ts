import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import type { Miniflare } from 'miniflare';
import type { TestCoordinator } from './fixture';
import { repository, workflowJob, workflowRun } from './payloads';
import { bundle, start } from './runtime';

const secret = 'test-webhook';
let runtime: Miniflare;
let origin: URL;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        bindings: { WEBHOOK_SECRET: secret },
        durableObjects: { COORDINATOR: { className: 'TestCoordinator', useSQLite: true } },
    });
    origin = await runtime.ready;
});
afterAll(() => runtime.dispose());

const installation = async () => (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('installation') as unknown as TestCoordinator;
const facts = async () => (await installation()).facts();
const jobRow = async (id: number) => (await facts()).jobs.find((row) => row.job_id === id);

async function deliver(event: string, delivery: string, payload: object, key = secret) {
    const body = JSON.stringify({ repository, ...payload });
    const response = await fetch(new URL('/github/webhook', origin), {
        method: 'POST',
        body,
        headers: {
            'X-GitHub-Event': event,
            'X-GitHub-Delivery': delivery,
            'X-Hub-Signature-256': `sha256=${createHmac('sha256', key).update(body).digest('hex')}`,
        },
    });
    return response.status;
}

const job = (id: number, changes: Partial<typeof workflowJob> = {}) => ({ ...workflowJob, id, ...changes });
const running = { status: 'in_progress', started_at: '2026-11-30T03:57:47Z', runner_id: 4 };
const finished = { ...running, status: 'completed', conclusion: 'success', completed_at: '2026-11-30T03:57:53Z' };

test('signed job deliveries apply once and never move a job backwards', async () => {
    expect(await deliver('workflow_job', 'forged', { workflow_job: job(1) }, 'wrong-secret')).toBe(401);
    expect((await facts()).jobs).toEqual([]);

    expect(await deliver('workflow_job', 'queued', { workflow_job: job(1) })).toBe(204);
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
        launch_failures: 0,
        gave_up_at: null,
    };
    expect(await jobRow(1)).toEqual(queued);
    await deliver('workflow_job', 'queued', { workflow_job: job(1, finished) });
    expect(await jobRow(1)).toEqual(queued);

    await deliver('workflow_job', 'started', { workflow_job: job(1, running) });
    await deliver('workflow_job', 'late-queued', { workflow_job: job(1) });
    expect(await jobRow(1)).toEqual({ ...queued, status: 'in_progress', started_at: Date.parse(running.started_at), runner_id: 4 });

    await deliver('workflow_job', 'completed', { workflow_job: job(1, finished) });
    const completed = {
        ...queued,
        status: 'completed',
        conclusion: 'success',
        started_at: Date.parse(finished.started_at),
        completed_at: Date.parse(finished.completed_at),
        runner_id: 4,
    };
    await deliver('workflow_job', 'late-started', { workflow_job: job(1, running) });
    await deliver('workflow_job', 'later-queued', { workflow_job: job(1) });
    expect(await jobRow(1)).toEqual(completed);

    await deliver('workflow_job', 'rerun', { workflow_job: job(1, { run_attempt: 2 }) });
    expect((await facts()).jobs.map((row) => [row.attempt, row.status])).toEqual([
        [1, 'completed'],
        [2, 'queued'],
    ]);
});

test('runs keep their pull request number and fork runs have none', async () => {
    expect(await deliver('workflow_run', 'run-requested', { action: 'requested', workflow_run: workflowRun })).toBe(204);
    await deliver('workflow_run', 'run-completed', { action: 'completed', workflow_run: { ...workflowRun, pull_requests: [] } });
    const fork = { ...workflowRun, id: 43, head_branch: 'patch-1', actor: { id: 1, login: 'contributor' }, pull_requests: [] };
    await deliver('workflow_run', 'fork-requested', { action: 'requested', workflow_run: fork });

    const row = {
        repo_id: repository.id,
        run_id: 42,
        attempt: 1,
        head_branch: workflowRun.head_branch,
        head_sha: workflowRun.head_sha,
        event: 'pull_request',
        actor: 'octocat',
        title: workflowRun.display_title,
        workflow_path: workflowRun.path,
        pr_number: 2,
    };
    expect((await facts()).runs).toEqual([row, { ...row, run_id: 43, head_branch: 'patch-1', actor: 'contributor', pr_number: null }]);
});

test('backfill adds missing queued jobs without regressing known ones, ignoring other labels', async () => {
    await deliver('workflow_job', 'done', { workflow_job: job(2, finished) });
    for (const [index, labels] of [['ubuntu-latest'], ['cloudflare=41/runner=2cpu-linux-x64'], ['self-hosted', ...workflowJob.labels]].entries()) {
        expect(await deliver('workflow_job', `other-${index}`, { workflow_job: job(3, { labels }) })).toBe(204);
    }
    await (
        await installation()
    ).backfill([
        { repositoryId: repository.id, jobs: [job(2), job(3, { labels: ['ubuntu-latest'] })] as never },
        { repositoryId: 99, jobs: [job(4)] as never },
    ]);
    const rows = (await facts()).jobs.filter((row) => Number(row.job_id) > 1);
    expect(rows.map((row) => [row.repo_id, row.job_id, row.status])).toEqual([
        [repository.id, 2, 'completed'],
        [99, 4, 'queued'],
    ]);
});
