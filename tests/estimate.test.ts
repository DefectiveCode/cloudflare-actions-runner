import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { runnerLabel } from '../app/lib/cloudflare';
import { combinedProgress, progressOf, progressText } from '../app/lib/estimate';
import { estimateSql } from '../app/server/queries';
import type { Snapshot } from '../app/lib/activity';
import type { TestCoordinator } from './fixture';
import { repository, workflowJob, workflowRun } from './payloads';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), { durableObjects: { CONTROLLER: { className: 'TestCoordinator', useSQLite: true } } });
    await runtime.ready;
});
afterAll(() => runtime.dispose());

const epoch = Date.now() - 86_400_000;

async function history(name: string) {
    const stub = (await coordinator(runtime, name)) as unknown as TestCoordinator;
    let id = 0;
    const add = async (jobName: string, seconds: number | null, { conclusion = 'success', path = '.github/workflows/ci.yml' } = {}) => {
        id += 1;
        const running = seconds === null;
        await stub.recordRun(`run-${id}`, repository, { ...workflowRun, id, path: `${path}@refs/heads/main` } as never);
        await stub.recordJob(`job-${id}`, repository, {
            ...workflowJob,
            id,
            run_id: id,
            name: jobName,
            labels: [runnerLabel(id, 'standard-3')],
            status: running ? 'in_progress' : 'completed',
            conclusion: running ? null : conclusion,
            created_at: new Date(epoch + id * 10_000_000).toISOString(),
            started_at: new Date(epoch + id * 10_000_000).toISOString(),
            completed_at: running ? null : new Date(epoch + id * 10_000_000 + seconds * 1000).toISOString(),
            runner_id: id,
        } as never);
        return id;
    };
    const estimate = async (jobId: number) => ((await stub.snapshot(7)) as unknown as Snapshot).estimates[jobId];
    return { add, estimate, stub };
}

test('the expected duration is the median of successful completions, and needs three of them', async () => {
    const { add, estimate } = await history('median');
    await add('Build', 100);
    await add('Build', 300);
    await add('Build', 9000, { conclusion: 'failure' });
    await add('Build', 9000, { conclusion: 'cancelled' });
    const running = await add('Build', null);
    expect(await estimate(running)).toEqual({ expectedSeconds: null, samples: 2 });
    await add('Build', 200);
    expect(await estimate(running)).toEqual({ expectedSeconds: 200, samples: 3 });
    await add('Build', 1000);
    expect(await estimate(running)).toEqual({ expectedSeconds: 250, samples: 4 });
});

test('each repository, workflow file and full job name keeps its own history, over the last twenty', async () => {
    const { add, estimate } = await history('keys');
    for (let index = 0; index < 25; index++) await add('test (a, 1)', index < 5 ? 5000 : 60);
    for (let index = 0; index < 3; index++) await add('test (a, 2)', 600);
    for (let index = 0; index < 3; index++) await add('test (a, 1)', 900, { path: '.github/workflows/nightly.yml' });
    const first = await add('test (a, 1)', null);
    const second = await add('test (a, 2)', null);
    const nightly = await add('test (a, 1)', null, { path: '.github/workflows/nightly.yml' });
    const fresh = await add('lint', null);
    expect(await estimate(first)).toEqual({ expectedSeconds: 60, samples: 20 });
    expect(await estimate(second)).toEqual({ expectedSeconds: 600, samples: 3 });
    expect(await estimate(nightly)).toEqual({ expectedSeconds: 900, samples: 3 });
    expect(await estimate(fresh)).toEqual({ expectedSeconds: null, samples: 0 });
});

test('the estimate query reads jobs through indexes', async () => {
    await history('plan');
    const plan = await (await storage(runtime, 'TestCoordinator', 'plan')).exec(`EXPLAIN QUERY PLAN ${estimateSql("jobs.status = 'in_progress'")}`);
    const steps = plan.map((row) => String(row.detail));
    expect(steps.filter((step) => /^SCAN (jobs|done|ran|runs)\b/.test(step))).toEqual([]);
    expect(steps.find((step) => step.startsWith('SEARCH done'))).toContain('jobs_history (repo_id=? AND name=? AND status=?)');
});

test('a running bar follows elapsed over expected, holds short of full, then reads as over usual', () => {
    const estimate = { expectedSeconds: 250, samples: 5 };
    expect(progressOf(100, estimate)).toEqual({ kind: 'running', percent: 40, elapsed: 100, expected: 250 });
    expect(progressOf(249, estimate)).toMatchObject({ kind: 'running', percent: 95 });
    expect(progressOf(250, estimate).kind).toBe('over');
    expect(progressText(progressOf(170, estimate))).toBe('~1m 20s left (usual 4m 10s)');
    expect(progressOf(370, estimate).kind).toBe('over');
    expect(progressText(progressOf(370, estimate))).toBe('2m 0s over usual');
    expect(progressText(progressOf(10, { expectedSeconds: null, samples: 2 }))).toContain('after 3 successful runs (2 so far)');
});

test('a matrix adds up the children it can estimate', () => {
    const child = (elapsed: number, expectedSeconds: number | null, samples = 3) => ({ elapsed, estimate: { expectedSeconds, samples } });
    expect(combinedProgress([child(60, 100), child(40, 100), child(500, null, 1)])).toMatchObject({ kind: 'running', percent: 50, expected: 200 });
    expect(combinedProgress([child(300, 100)]).kind).toBe('over');
    expect(combinedProgress([child(5, null, 1), child(5, null, 2)])).toEqual({ kind: 'learning', samples: 2 });
});
