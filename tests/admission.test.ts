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

test('a failed JIT request or start frees its slot, backs off and gives the job up once its retries are spent', async () => {
    const { stub, send, query, launches, starts, container } = await installation('failures');
    const job = async () => (await query('SELECT launch_failures, gave_up_at FROM jobs'))[0];
    const expireBackoff = () => query('UPDATE launches SET stopped_at = 1');
    await stub.saveSettings({ concurrent: 2, unclaimed: 5, lifetime: 60, retries: 2 });
    await stub.failJit(1);
    await send(1);
    const [failed] = await launches();
    expect(failed).toMatchObject({ runner_id: null, stop_reason: 'failed_to_start', cleanup: null });
    expect(failed.stopped_at).not.toBeNull();
    expect(await starts(failed.name)).toEqual([]);
    expect(await job()).toEqual({ launch_failures: 1, gave_up_at: null });

    await send(1);
    expect(await launches()).toHaveLength(1);
    expect(await stub.armed()).toBe(Number(failed.stopped_at) + 30_000);

    await stub.issueJit('test-start-failure');
    await expireBackoff();
    await stub.tick();
    const rejected = (await launches())[1];
    expect(rejected).toMatchObject({ runner_id: 2, stop_reason: 'failed_to_start', cleanup: 'removed' });
    expect(rejected.name).not.toBe(failed.name);
    expect(await stub.deletions()).toEqual([2]);
    await container(rejected.name).start('late', 60_000);
    expect(await starts(rejected.name)).toHaveLength(1);

    await expireBackoff();
    await stub.tick();
    expect((await job()).launch_failures).toBe(3);
    expect((await job()).gave_up_at).not.toBeNull();
    await expireBackoff();
    await stub.tick();
    expect(await launches()).toHaveLength(3);

    await container('stopped-first').stop();
    await container('stopped-first')
        .recreate()
        .catch(() => {});
    await container('stopped-first').start('jit', 60_000);
    expect(await starts('stopped-first')).toEqual([]);
    await Promise.all([container('twice').start('jit', 60_000), container('twice').start('jit', 60_000)]);
    expect(await starts('twice')).toHaveLength(1);
});

test('an unclaimed runner is removed from GitHub before it is stopped, and only a still-queued job is charged', async () => {
    const { stub, send, query, launches, container } = await installation('unclaimed');
    const overdue = (name: unknown) => query(`UPDATE launches SET pickup_by = 1 WHERE name = '${name}'`);
    const failures = async () => (await query('SELECT job_id, status, launch_failures FROM jobs ORDER BY job_id')).map(Object.values);
    await stub.saveSettings({ concurrent: 1, unclaimed: 2, lifetime: 60, retries: 3 });
    await send(1);
    await send(2, { created_at: '2026-11-30T03:57:00Z' });
    const [first] = await launches();
    expect(await stub.armed()).toBe(Number(first.pickup_by));

    await overdue(first.name);
    await stub.refuseDelete(true);
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ stopped_at: null, stop_requested_at: null });
    expect(await container(first.name).isRunning()).toBe(true);
    const retryAt = Number(await stub.armed());
    expect(retryAt).toBeLessThanOrEqual(Date.now() + 30_000);
    await Bun.sleep(5);
    await send(2);
    expect(await stub.armed()).toBe(retryAt);

    await stub.refuseDelete(false);
    await stub.forgetRunner(1);
    await stub.reportJob(1, { status: 'completed', conclusion: 'cancelled' });
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ stop_reason: 'unclaimed_timeout', cleanup: 'removed' });
    expect(await container(first.name).isRunning()).toBe(false);
    expect(await stub.deletions()).toEqual([1]);
    expect(await failures()).toEqual([
        [1, 'completed', 0],
        [2, 'queued', 1],
    ]);

    await query('UPDATE launches SET stopped_at = 1');
    await stub.tick();
    const replacement = (await launches())[1];
    expect(replacement).toMatchObject({ runner_id: 2, stopped_at: null });
    expect(await container(replacement.name).isRunning()).toBe(true);
});

test('a claim that arrives during pickup expiry, or in the job lookup, is neither stopped as unclaimed nor charged', async () => {
    const { stub, send, query, launches, container } = await installation('claimed-late');
    const failures = async () => (await query('SELECT SUM(launch_failures) AS total FROM jobs'))[0].total;
    await send(1);
    await send(2);
    const [first, second] = await launches();
    await query(`UPDATE launches SET pickup_by = 1 WHERE name = '${first.name}'`);
    await stub.claimDuringDelete({ ...workflowJob, id: 1, ...running(first.runner_id) });
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ stopped_at: null, stop_requested_at: null, stop_reason: null });
    expect(await container(first.name).isRunning()).toBe(true);

    await stub.reportJob(2, { ...running(second.runner_id), ...done, completed_at: new Date(Date.now() - 1000).toISOString() } as never);
    await container(second.name).exit();
    while ((await launches())[1].stop_reason !== 'completed') await stub.tick();
    expect(await query('SELECT * FROM pending_charges')).toEqual([]);
    expect(await failures()).toBe(0);
});

test('concurrent failures each count once and move on from a job that has given up', async () => {
    const { stub, send, query, launches } = await installation('charges');
    const jobs = async () => (await query('SELECT launch_failures, gave_up_at IS NOT NULL AS gave_up FROM jobs ORDER BY job_id')).map(Object.values);
    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 60, retries: 0 });
    await send(1);
    await send(2);
    await query('UPDATE launches SET pickup_by = 1');
    await stub.holdLookups(4);
    await stub.tick();
    expect(await jobs()).toEqual([
        [1, 1],
        [1, 1],
    ]);
    await stub.tick();
    expect(await jobs()).toEqual([
        [1, 1],
        [1, 1],
    ]);
    expect((await launches()).map((row) => row.stop_reason)).toEqual(['unclaimed_timeout', 'unclaimed_timeout']);
    expect(await query('SELECT * FROM pending_charges')).toEqual([]);
});

test('a claimed runner is stopped at its lifetime, and the alarm follows the earliest deadline', async () => {
    const { stub, send, query, launches, container } = await installation('lifetime');
    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 60, retries: 3 });
    await send(1);
    await send(2);
    const [first, second] = await launches();
    await send(1, running(first.runner_id));
    expect(await stub.armed()).toBe(Number(second.pickup_by));
    await send(2, running(second.runner_id));
    expect(Number(await stub.armed())).toBeLessThan(Number(first.stop_by));

    await query(`UPDATE launches SET stop_by = 1 WHERE name = '${first.name}'`);
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ stop_reason: 'lifetime_limit', cleanup: 'removed' });
    expect(await container(first.name).isRunning()).toBe(false);
    expect((await launches())[1]).toMatchObject({ stopped_at: null });
    await send(1, done);
    expect((await launches())[0].stop_reason).toBe('lifetime_limit');
    expect((await query('SELECT SUM(launch_failures) AS total FROM jobs'))[0].total).toBe(0);

    await query(`UPDATE launches SET stop_by = 1 WHERE name = '${second.name}'`);
    await container(second.name).failProbe();
    await stub.breakAlarm(true);
    expect(
        await stub.tick().then(
            () => 'ran',
            () => 'threw'
        )
    ).toBe('threw');
    expect(Number(await stub.armed())).toBeLessThanOrEqual(Date.now() + 30_000);
    await stub.breakAlarm(false);
    await stub.tick();
    expect((await launches())[1]).toMatchObject({ stop_reason: 'lifetime_limit' });

    await stub.holdJit();
    const held = send(3);
    while ((await launches()).length < 3) await Bun.sleep(5);
    await send(3, done);
    await query('UPDATE launches SET stop_by = 1 WHERE stopped_at IS NULL');
    await stub.tick();
    expect((await launches())[2]).toMatchObject({ stop_reason: 'lifetime_limit' });
    await stub.releaseJit();
    await held;
    expect(await container((await launches())[2].name).starts()).toEqual([]);
});

test('a container exit frees its slot at once and admits the next queued job', async () => {
    const { stub, send, launches, container } = await installation('installation');
    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 60, retries: 3 });
    const settled = async (index: number) => {
        while (!(await launches())[index]?.runner_id) await Bun.sleep(10);
        return (await launches())[index];
    };
    for (let id = 1; id <= 3; id++) await send(id);
    const first = await settled(0);
    await send(1, running(first.runner_id));
    await container(first.name).exit();
    const second = await settled(1);
    expect((await launches())[0]).toMatchObject({ stop_reason: 'lost' });
    const completedAt = new Date(Date.now() - 1000).toISOString();
    await send(1, { ...running(first.runner_id), ...done, completed_at: completedAt });
    expect((await launches())[0]).toMatchObject({ stop_reason: 'completed' });

    await send(2, running(second.runner_id));
    await send(2, { ...running(second.runner_id), ...done });
    await container(second.name).exit();
    await settled(2);
    expect((await launches())[1]).toMatchObject({ stop_reason: 'completed' });
    expect((await launches()).filter((row) => row.stopped_at === null)).toHaveLength(1);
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
