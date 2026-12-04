import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import type { Snapshot } from '../app/lib/activity';
import type { SearchResults } from '../app/lib/search';
import type { TestCoordinator } from './fixture';
import { repository } from './payloads';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), { durableObjects: { CONTROLLER: { className: 'TestCoordinator', useSQLite: true } } });
    await runtime.ready;
});
afterAll(() => runtime.dispose());

type Seed = [jobId: number, attempt: number, name: string, conclusion: string];

async function seeded(name: string, jobs: Seed[]) {
    const stub = (await coordinator(runtime, name)) as unknown as TestCoordinator;
    await stub.search('');
    const sql = await storage(runtime, 'TestCoordinator', name);
    const now = Date.now();
    await sql.exec('INSERT INTO repositories (repo_id, full_name) VALUES (?, ?)', repository.id, repository.full_name);
    for (const [id, attempt, job, conclusion] of jobs) {
        await sql.exec(
            `INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, status, conclusion, queued_at, started_at, completed_at, head_branch, head_sha)
            VALUES (?, ?, ?, 1, ?, 'completed', ?, ?, ?, ?, 'twins', 'feed')`,
            repository.id,
            id,
            attempt,
            job,
            conclusion,
            now - 1000 + id,
            now - 1000,
            now - 900
        );
    }
    const shown = async () => ((await stub.search('test')) as unknown as SearchResults).jobs.map(({ jobId }) => jobId).sort((a, b) => a - b);
    const change = async () => ((await stub.snapshot(1)) as unknown as Snapshot).changes[0];
    return { stub, shown, change };
}

test('re-running one of two same-named jobs replaces the failed twin, even when it has the lower ID', async () => {
    const { stub, shown, change } = await seeded('twins', [
        [10, 1, 'Test', 'failure'],
        [11, 1, 'Test', 'success'],
        [20, 2, 'Test', 'success'],
    ]);
    expect(await shown()).toEqual([11, 20]);
    expect((await change()).outcome).toBe('Succeeded');
    expect(await stub.workflows(repository.id, 1)).toMatchObject([{ state: 'succeeded' }]);
});

test('a canceled twin is replaced before a passing one, and a failed twin that was not re-run stays', async () => {
    const canceled = await seeded('canceled-twin', [
        [10, 1, 'Test', 'cancelled'],
        [11, 1, 'Test', 'success'],
        [20, 2, 'Test', 'success'],
    ]);
    expect(await canceled.shown()).toEqual([11, 20]);
    const { shown, change } = await seeded('two-failed', [
        [10, 1, 'Test', 'failure'],
        [11, 1, 'Test', 'failure'],
        [20, 2, 'Test', 'success'],
    ]);
    expect(await shown()).toEqual([10, 20]);
    expect((await change()).outcome).toBe('Failed');
});

test('each attempt replaces only as many same-named jobs as it ran, newest first', async () => {
    const { shown } = await seeded('chain', [
        [10, 1, 'Test', 'success'],
        [11, 1, 'Test', 'success'],
        [12, 1, 'Test', 'success'],
        [20, 2, 'Test', 'success'],
        [30, 3, 'Test', 'skipped'],
        [31, 3, 'Test', 'success'],
    ]);
    expect(await shown()).toEqual([10, 31]);
});
