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
    const label = async () => (await query('SELECT failures, next_launch_at - last_counted_at AS backoff FROM labels'))[0];
    const elapse = () => query('UPDATE labels SET last_counted_at = last_counted_at - 600000, next_launch_at = next_launch_at - 600000');
    const overdue = (column: 'pickup_by' | 'stop_by', name: unknown) => query(`UPDATE launches SET ${column} = 1 WHERE name = '${name}'`);
    const live = async () => (await launches()).filter((row) => row.stopped_at === null);
    const until = async (condition: () => Promise<boolean>) => {
        while (!(await condition())) await Bun.sleep(5);
    };
    return { stub, send, query, launches, stop, starts, container, label, elapse, overdue, live, until };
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

test('failures count once per round, back off, pause the label with one probe and reset on a settings save', async () => {
    const { stub, send, query, launches, starts, container, label, elapse } = await installation('rounds');
    const settings = { concurrent: 5, unclaimed: 5, lifetime: 60, retries: 3 };
    await stub.saveSettings(settings);
    await stub.failJit(1000);
    await stub.backfill([{ repository, jobs: [1, 2, 3, 4, 5].map((id) => ({ ...workflowJob, id })) as never }]);
    expect(await launches()).toHaveLength(5);
    expect(await label()).toEqual({ failures: 1, backoff: 30_000 });
    const [{ next_launch_at }] = await query('SELECT next_launch_at FROM labels');
    expect(await stub.armed()).toBe(Number(next_launch_at));
    await send(1);
    expect(await launches()).toHaveLength(5);

    for (const [failures, backoff] of [
        [2, 60_000],
        [3, 90_000],
        [4, 300_000],
    ]) {
        await elapse();
        await stub.tick();
        expect(await label()).toEqual({ failures, backoff });
    }
    expect(await launches()).toHaveLength(20);
    await elapse();
    await stub.tick();
    await stub.tick();
    expect(await launches()).toHaveLength(21);
    expect((await query('SELECT SUM(misses) AS total FROM jobs'))[0].total).toBe(0);

    await stub.saveSettings({ ...settings, retries: 0 });
    expect(await launches()).toHaveLength(26);
    expect(await label()).toEqual({ failures: 1, backoff: 300_000 });

    await stub.failJit(0);
    await stub.issueJit('test-start-failure');
    await elapse();
    await stub.tick();
    const rejected = (await launches()).at(-1)!;
    expect(rejected).toMatchObject({ stop_reason: 'failed_to_start', cleanup: 'removed' });
    expect(await stub.deletions()).toEqual([Number(rejected.runner_id)]);
    await container(rejected.name).start('late', 60_000);
    expect(await starts(rejected.name)).toHaveLength(1);
    await container('stopped-first').stop();
    await container('stopped-first')
        .recreate()
        .catch(() => {});
    await container('stopped-first').start('jit', 60_000);
    expect(await starts('stopped-first')).toEqual([]);
    await Promise.all([container('twice').start('jit', 60_000), container('twice').start('jit', 60_000)]);
    expect(await starts('twice')).toHaveLength(1);
});

test('only jobs that waited through an idle window collect misses, and a stuck job drops out while siblings run', async () => {
    const { stub, send, query, launches, label, elapse, overdue, live } = await installation('misses');
    const jobs = async () => (await query('SELECT job_id, status, misses FROM jobs ORDER BY job_id')).map(Object.values);
    const expire = async () => {
        await overdue('pickup_by', (await live())[0].name);
        await stub.tick();
    };
    await stub.saveSettings({ concurrent: 1, unclaimed: 2, lifetime: 60, retries: 1 });
    await send(9);
    await send(9, { ...done, conclusion: 'cancelled' });
    await Bun.sleep(5);
    await send(1);
    await expire();
    expect((await launches())[0]).toMatchObject({ stop_reason: 'unclaimed_timeout', cleanup: 'removed' });
    expect(await label()).toBeUndefined();

    await stub.forgetRunner(Number((await live())[0].runner_id));
    await expire();
    expect((await launches())[1]).toMatchObject({ stop_reason: 'unclaimed_timeout', cleanup: 'absent' });
    expect(await label()).toBeUndefined();

    await expire();
    expect(await label()).toEqual({ failures: 1, backoff: 30_000 });
    await elapse();
    await stub.tick();
    await Bun.sleep(5);
    await send(2);
    await expire();
    expect(await label()).toEqual({ failures: 2, backoff: 300_000 });
    expect(await jobs()).toEqual([
        [1, 'queued', 2],
        [2, 'queued', 0],
        [9, 'completed', 0],
    ]);

    await elapse();
    await stub.tick();
    const [probe] = await live();
    await send(2, running(probe.runner_id));
    expect((await label()).failures).toBe(0);
    expect((await jobs())[0]).toEqual([1, 'queued', 2]);
    await stub.tick();
    expect(await launches()).toHaveLength(5);

    await send(1, running(99));
    expect((await jobs())[0]).toEqual([1, 'in_progress', 2]);
});

test('pickup expiry keeps one retry time while GitHub refuses, and a claim during the delete wins', async () => {
    const { stub, send, query, launches, container, label, overdue, until } = await installation('unclaimed');
    await stub.saveSettings({ concurrent: 1, unclaimed: 2, lifetime: 60, retries: 3 });
    await send(1);
    const [first] = await launches();
    expect(await stub.armed()).toBe(Number(first.pickup_by));

    await overdue('pickup_by', first.name);
    await stub.refuseDelete(true);
    await stub.tick();
    const [refused] = await launches();
    expect(refused).toMatchObject({ stopped_at: null, stop_requested_at: null });
    expect(await stub.armed()).toBe(Number(refused.retry_at));
    expect(Number(refused.retry_at)).toBeLessThanOrEqual(Date.now() + 30_000);
    await Bun.sleep(5);
    await send(1);
    expect(await stub.armed()).toBe(Number(refused.retry_at));

    await stub.refuseDelete(false);
    await stub.claimDuringDelete({ ...workflowJob, id: 1, ...running(first.runner_id) });
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ stopped_at: null, stop_requested_at: null, stop_reason: null });
    expect(await container(first.name).isRunning()).toBe(true);

    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 60, retries: 3 });
    await send(2);
    const second = (await launches())[1];
    await stub.holdDelete();
    await overdue('pickup_by', second.name);
    const expiring = stub.tick();
    await until(async () => (await launches())[1].stop_reason === 'unclaimed_timeout');
    await container(second.name).exit();
    const exiting = stub.exited(String(second.name));
    await until(async () => (await launches())[1].stopped_at !== null);
    await stub.releaseDelete();
    await Promise.all([expiring, exiting]);
    expect((await launches())[1].stop_reason).toBe('unclaimed_timeout');

    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 2, retries: 3 });
    const third = (await launches())[2];
    expect(third.pickup_by).toBe(third.stop_by);
    await query(`UPDATE launches SET pickup_by = 1, stop_by = 1 WHERE name = '${third.name}'`);
    await stub.tick();
    expect((await launches())[2].stop_reason).toBe('unclaimed_timeout');
    expect((await label()).failures).toBe(1);
});

test('the lifetime deadline holds when probes and deletes hang or throw, and the alarm survives a failed pass', async () => {
    const { stub, send, launches, container, overdue, until } = await installation('lifetime');
    const reason = async (index: number) => (await launches())[index]?.stop_reason;
    await stub.saveSettings({ concurrent: 3, unclaimed: 2, lifetime: 60, retries: 3 });
    for (let id = 1; id <= 3; id++) await send(id);
    const [first, second, third] = await launches();
    await send(1, running(first.runner_id));
    expect(await stub.armed()).toBe(Number(second.pickup_by));
    await send(2, done);
    await send(3, done);

    await stub.breakAlarm(true);
    expect(
        await stub.tick().then(
            () => 'ran',
            () => 'threw'
        )
    ).toBe('threw');
    const recovery = Number(await stub.armed());
    expect(recovery).toBeLessThanOrEqual(Date.now() + 30_000);
    await send(1, running(first.runner_id));
    expect(await stub.armed()).toBe(recovery);
    await stub.breakAlarm(false);

    await container(first.name).holdProbe();
    await container(second.name).failProbe();
    await overdue('stop_by', second.name);
    const held = stub.tick();
    await until(async () => (await reason(1)) === 'lifetime_limit');
    await container(first.name).releaseProbe();
    await held;
    expect(
        await container(second.name)
            .isRunning()
            .catch(() => 'unprobeable')
    ).toBe('unprobeable');

    await stub.refuseDelete(true);
    await stub.holdDelete();
    await overdue('stop_by', third.name);
    const deleting = stub.tick();
    await until(async () => (await reason(2)) === 'lifetime_limit');
    await stub.releaseDelete();
    await deleting;
    expect((await launches())[2].cleanup).toBeNull();
    await stub.refuseDelete(false);

    await stub.holdJit();
    const launching = send(4);
    await until(async () => (await launches()).length === 4);
    await send(4, done);
    await overdue('stop_by', (await launches())[3].name);
    await stub.tick();
    expect(await reason(3)).toBe('lifetime_limit');
    await stub.releaseJit();
    await launching;
    expect(await container((await launches())[3].name).starts()).toEqual([]);
});

test('a container exit frees its slot at once and admits the next queued job', async () => {
    const { stub, send, launches, container, label } = await installation('installation');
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

    const third = await settled(2);
    await container(third.name).exit();
    while (!(await label())) await Bun.sleep(10);
    expect((await launches())[2]).toMatchObject({ stop_reason: 'failed_to_start' });
    await send(3, running(third.runner_id));
    expect((await launches())[2]).toMatchObject({ stop_reason: 'lost' });
    expect((await label()).failures).toBe(0);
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
