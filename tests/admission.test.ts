import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import type { AdmissionCoordinator, TestContainer } from './fixture';
import { repository, workflowJob } from './payloads';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        durableObjects: {
            COORDINATOR: { className: 'AdmissionCoordinator', useSQLite: true },
            RUNNER: { className: 'TestContainer', useSQLite: true },
        },
    });
    await runtime.ready;
});
afterAll(() => runtime.dispose());

async function installation(name: string) {
    const stub = (await coordinator(runtime, name)) as unknown as AdmissionCoordinator;
    let deliveries = 0;
    const send = (id: number, changes: object = {}, from = repository, delivery = `delivery-${deliveries++}`) =>
        stub.recordJob(delivery, from, { ...workflowJob, id, ...changes } as never);
    const query = async (sql: string) => (await storage(runtime, 'AdmissionCoordinator', name)).exec(sql);
    const launches = () => query('SELECT * FROM launches ORDER BY rowid');
    const stop = (launch: unknown) => query(`UPDATE launches SET stopped_at = 1 WHERE name = '${launch}'`);
    const namespace = await runtime.getDurableObjectNamespace('RUNNER');
    const container = (launch: unknown) => namespace.getByName(String(launch)) as unknown as TestContainer;
    const starts = (launch: unknown) => container(launch).starts();
    return { stub, send, query, launches, stop, starts, container };
}

const running = (runnerId: unknown) => ({ status: 'in_progress', started_at: '2026-11-30T03:57:47Z', runner_id: runnerId });
const done = { status: 'completed', conclusion: 'success', completed_at: '2026-11-30T03:57:53Z' };

test('five queued jobs at limit two launch twice and the rest as slots free, whatever is redelivered or requeued', async () => {
    const { stub, send, launches, stop, starts } = await installation('queue');
    for (let id = 1; id <= 5; id++) await send(id);

    const first = await launches();
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({
        repo_id: repository.id,
        label: 'cloudflare=42/runner=2cpu-linux-x64',
        runner_id: 1,
        profile: '2cpu-linux-x64',
        claimed_at: null,
        stopped_at: null,
        stop_reason: null,
    });
    expect(Number(first[0].pickup_by) - Number(first[0].launched_at)).toBe(5 * 60_000);
    expect(Number(first[0].stop_by) - Number(first[0].launched_at)).toBe(60 * 60_000);
    expect((await stub.requests())[0]).toEqual({
        owner: 'DefectiveCode',
        repo: 'cloudflare-actions-runner',
        name: String(first[0].name),
        labels: ['cloudflare=42/runner=2cpu-linux-x64'],
    });
    expect(await starts(first[0].name)).toEqual([{ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: `jit-${first[0].name}` }, enableInternet: true }]);

    await send(1, {}, repository, 'delivery-0');
    await send(1);
    await stub.recordRun('run', repository, { id: 42, run_attempt: 1, pull_requests: [] } as never);
    expect(await launches()).toHaveLength(2);

    await send(2, running(first[0].runner_id));
    expect((await launches()).map((row) => row.claimed_at !== null)).toEqual([true, false]);

    await send(2, done);
    expect(await launches()).toHaveLength(2);
    await stop(first[0].name);
    await send(2, done);
    expect(await launches()).toHaveLength(3);

    await stop(first[1].name);
    await send(1, done);
    await stop((await launches())[2].name);
    await send(3, done);
    expect(await launches()).toHaveLength(5);
    expect((await launches()).filter((row) => row.stopped_at === null)).toHaveLength(2);
});

test('assigned runners stop covering the queue, per repository', async () => {
    const { stub, send, launches } = await installation('repositories');
    await stub.saveSettings({ concurrent: 8, unclaimed: 5, lifetime: 60, retries: 3 });
    const other = { ...repository, id: 99, full_name: 'DefectiveCode/other' };
    await send(1);
    await send(2, {}, other);
    expect((await launches()).map((row) => [row.repo_id, row.runner_id])).toEqual([
        [repository.id, 1],
        [99, 1],
    ]);

    await send(7, running(1));
    expect((await launches()).map((row) => [row.repo_id, row.claimed_at !== null])).toEqual([
        [repository.id, true],
        [99, false],
        [repository.id, false],
    ]);
});

test('a failed JIT request or container start keeps its slot and is never launched twice', async () => {
    const { stub, send, launches, starts, container } = await installation('jit');
    await stub.failJit(1);
    await send(1);
    const [failed] = await launches();
    expect(failed).toMatchObject({ runner_id: null, stopped_at: null, stop_reason: null, cleanup: null });
    expect(await starts(failed.name)).toEqual([]);

    await send(1);
    await send(1, {}, repository, 'delivery-0');
    expect(await launches()).toEqual([failed]);
    expect(await stub.requests()).toHaveLength(1);

    await stub.issueJit('test-start-failure');
    await send(2);
    const rejected = (await launches())[1];
    expect(rejected).toMatchObject({ runner_id: 2, stopped_at: null, stop_reason: null });
    await send(2);
    expect(await launches()).toEqual([failed, rejected]);
    expect(await starts(rejected.name)).toHaveLength(1);

    await Promise.all([container('twice').start('jit', 60_000), container('twice').start('jit', 60_000)]);
    expect(await starts('twice')).toHaveLength(1);
});

test('lowering the limit drains without stopping runners, and raising it or backfilling admits waiting jobs', async () => {
    const { stub, send, launches, stop } = await installation('drain');
    for (let id = 1; id <= 4; id++) await send(id);
    const before = await launches();

    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 60, retries: 3 });
    await send(1);
    expect(await launches()).toEqual(before);

    await stop(before[0].name);
    await send(1);
    expect(await launches()).toHaveLength(2);

    await stop(before[1].name);
    await send(1);
    expect(await launches()).toHaveLength(3);

    const renamed = { ...repository, full_name: 'DefectiveCode/renamed' };
    await stub.recordRun('renamed', renamed, { id: 42, run_attempt: 1, pull_requests: [] } as never);
    await stub.saveSettings({ concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3 });
    expect(await launches()).toHaveLength(4);
    expect((await stub.requests()).at(-1)!.repo).toBe('renamed');

    await stub.saveSettings({ concurrent: 3, unclaimed: 5, lifetime: 60, retries: 3 });
    for (const row of await launches()) await stop(row.name);
    await stub.backfill([{ repository: renamed, jobs: [] }]);
    expect((await launches()).filter((row) => row.stopped_at === null)).toHaveLength(3);
});
