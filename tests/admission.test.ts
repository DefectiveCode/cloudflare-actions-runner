import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { result } from '../app/lib/activity';
import type { AdmissionCoordinator, TestContainer } from './fixture';
import { repository, workflowJob } from './payloads';
import { runnerVersion } from '../app/lib/cloudflare';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

async function boot() {
    const booted = start(await bundle('tests/fixture.ts'), {
        durableObjects: {
            CONTROLLER: { className: 'AdmissionCoordinator', useSQLite: true },
            RUNNERS: { className: 'TestContainer', useSQLite: true },
        },
    });
    await booted.ready;
    return booted;
}

beforeAll(async () => {
    runtime = await boot();
});
afterAll(() => runtime.dispose());

async function installation(name: string, host = runtime) {
    const stub = (await coordinator(host, name)) as unknown as AdmissionCoordinator;
    let deliveries = 0;
    const send = (id: number, changes: object = {}, from = repository, delivery = `delivery-${deliveries++}`) =>
        stub.recordJob(delivery, from, { ...workflowJob, id, ...changes } as never);
    const query = async (sql: string, ...values: (string | number)[]) => (await storage(host, 'AdmissionCoordinator', name)).exec(sql, ...values);
    const launches = () => query('SELECT * FROM launches ORDER BY rowid');
    const stop = (launch: unknown) => query('UPDATE launches SET stopped_at = 1 WHERE name = ?', String(launch));
    const namespace = await host.getDurableObjectNamespace('RUNNERS');
    const container = (launch: unknown) => namespace.getByName(String(launch)) as unknown as TestContainer;
    const starts = (launch: unknown) => container(launch).starts();
    const label = async () => (await query('SELECT failures, next_launch_at - last_counted_at AS backoff FROM labels'))[0];
    const elapse = () => query('UPDATE labels SET last_counted_at = last_counted_at - 600000, next_launch_at = next_launch_at - 600000');
    const overdue = (column: 'pickup_by' | 'stop_by' | 'retry_at', launch: unknown) =>
        query(`UPDATE launches SET ${column} = 1 WHERE name = ?`, String(launch));
    const live = async () => (await launches()).filter((row) => row.stopped_at === null);
    const until = async (condition: () => Promise<boolean>) => {
        while (!(await condition())) await Bun.sleep(5);
    };
    const closed = async () => {
        await until(async () => (await live()).length === 0);
        await stub.idle();
    };
    return { stub, send, query, launches, stop, starts, container, label, elapse, overdue, live, until, closed };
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
        label: 'cloudflare=42/runner=standard-3',
        runner_id: 1,
        profile: 'standard-3',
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
        labels: ['cloudflare=42/runner=standard-3'],
    });
    expect(await starts(first[0].name)).toEqual([
        {
            image: 'test-image',
            instance: 'standard-3',
            env: {
                ACTIONS_RUNNER_INPUT_JITCONFIG: `jit-${first[0].name}`,
                ACTIONS_RUNNER_RETURN_VERSION_DEPRECATED_EXIT_CODE: '1',
                ACTIONS_RUNNER_PRINT_LOG_TO_STDOUT: '0',
            },
            enableInternet: true,
        },
    ]);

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

test('the label picks the machine type each launch records and starts, and an unknown type is not ours', async () => {
    const { stub, send, launches, starts } = await installation('machines');
    await stub.saveSettings({ concurrent: 20, unclaimed: 5, lifetime: 60, retries: 3 });
    const types = ['lite', 'basic', 'standard-1', 'standard-2', 'standard-3', 'standard-4'] as const;
    for (const [index, type] of [...types, 'standard-5', '2cpu-linux-x64'].entries()) {
        await send(index + 1, { run_id: index + 1, labels: [`cloudflare=${index + 1}/runner=${type}`] });
    }
    const launched = await launches();
    expect(launched.map((row) => row.profile)).toEqual([...types]);
    expect(await Promise.all(launched.map(async (row) => (await starts(row.name))[0]))).toMatchObject(types.map((instance) => ({ instance })));
    expect((await stub.snapshot(7)).jobs.map((job) => [job.id, job.profile])).toEqual(types.map((type, index) => [index + 1, type]));
});

test('a custom size is admitted in any order and starts the container with that instance', async () => {
    const { stub, send, launches, starts } = await installation('custom');
    await stub.saveSettings({ concurrent: 20, unclaimed: 5, lifetime: 60, retries: 3 });
    const labels = ['cloudflare=1/cpu=2/ram=8/disk=16', 'cloudflare=2/disk=2/cpu=0.5/ram=0.5', 'cloudflare=3/cpu=2/ram=8'];
    for (const [index, label] of labels.entries()) await send(index + 1, { run_id: index + 1, labels: [label] });
    const launched = await launches();
    expect(launched.map((row) => row.profile)).toEqual(['cpu=2/ram=8/disk=16', 'disk=2/cpu=0.5/ram=0.5']);
    expect(await Promise.all(launched.map(async (row) => (await starts(row.name))[0]))).toMatchObject([
        { instance: { vcpu: 2, memoryMib: 8192, diskMb: 16000 } },
        { instance: { vcpu: 0.5, memoryMib: 512, diskMb: 2000 } },
    ]);
    expect((await stub.snapshot(7)).jobs.map((job) => job.profile)).toEqual(['cpu=2/ram=8/disk=16', 'disk=2/cpu=0.5/ram=0.5']);
});

test('a completed job stops its container at once, and an unfinished step marks the runner lost only when GitHub concludes failure', async () => {
    const { stub, send, launches, container, until } = await installation('finished');
    await send(1);
    await send(2);
    const [first, second] = await launches();
    await send(1, running(first.runner_id));
    await send(2, running(second.runner_id));
    const failed = (runnerId: unknown, status: string) => ({
        ...done,
        conclusion: 'failure',
        runner_id: runnerId,
        completed_at: new Date(Date.now() - 1000).toISOString(),
        steps: [{ name: 'Setup Bun', number: 1, status, conclusion: null }],
    });
    await send(1, failed(first.runner_id, 'in_progress'));
    await send(2, failed(second.runner_id, 'completed'));
    await until(async () => (await launches()).every((row) => row.stopped_at !== null));
    await stub.idle();
    expect([await container(first.name).isRunning(), await container(second.name).isRunning()]).toEqual([false, false]);
    await send(1, running(first.runner_id));
    await send(2, failed(second.runner_id, 'completed'));

    const snapshot = await stub.snapshot(7);
    const reasons = Object.fromEntries(snapshot.launches.map((launch) => [launch.jobId, launch.stopReason]));
    expect(reasons).toEqual({ 1: 'lost', 2: 'completed' });
    expect(
        snapshot.jobs.map((job) =>
            result(
                job,
                snapshot.launches.find((launch) => launch.jobId === job.id)
            )
        )
    ).toEqual(['Runner problem', 'Job failed']);

    await send(2, failed(second.runner_id, 'queued'));
    expect((await stub.snapshot(7)).launches.find((launch) => launch.jobId === 2)!.stopReason).toBe('lost');
});

test('a queued job that is later skipped completes, stops driving launches and leaves the dashboard', async () => {
    const { stub, send, query, launches, stop } = await installation('skipped');
    await send(1);
    const [first] = await launches();
    expect((await stub.snapshot(7)).jobs).toHaveLength(1);

    const skipped = { ...done, conclusion: 'skipped' };
    await send(1, skipped);
    await stop(first.name);
    await send(1, skipped);
    expect(await query('SELECT status, conclusion FROM jobs')).toEqual([{ status: 'completed', conclusion: 'skipped' }]);
    expect(await launches()).toHaveLength(1);
    expect((await stub.snapshot(7)).jobs).toEqual([]);
    expect((await stub.search('')).jobs).toEqual([]);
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
    const { stub, send, query, launches, starts, container, label, elapse, closed, overdue, live, until } = await installation('rounds');
    const pass = async () => {
        await stub.tick();
        await closed();
    };
    const settings = { concurrent: 5, unclaimed: 5, lifetime: 60, retries: 3 };
    await stub.saveSettings(settings);
    await stub.failJit(1000);
    await stub.backfill([{ repository, jobs: [1, 2, 3, 4, 5].map((id) => ({ ...workflowJob, id })) as never }]);
    await closed();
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
        await pass();
        expect(await label()).toEqual({ failures, backoff });
    }
    expect(await launches()).toHaveLength(20);
    await elapse();
    await pass();
    await pass();
    expect(await launches()).toHaveLength(21);
    expect((await query('SELECT SUM(misses) AS total FROM jobs'))[0].total).toBe(0);

    await stub.saveSettings({ ...settings, retries: 0 });
    await closed();
    expect(await launches()).toHaveLength(26);
    expect(await label()).toEqual({ failures: 1, backoff: 300_000 });

    await stub.failJit(0);
    await stub.issueJit('test-start-failure');
    await elapse();
    await pass();
    const rejected = (await launches()).at(-1)!;
    expect(rejected).toMatchObject({ stop_reason: 'failed_to_start', cleanup: 'removed' });
    expect(await stub.deletions()).toEqual([Number(rejected.runner_id)]);
    await container(rejected.name).start('late', 'lite', 60_000);
    expect(await starts(rejected.name)).toHaveLength(1);
    const counted = await label();
    await stub.refuseDelete(true);
    await elapse();
    const attempts = await stub.deleteAttempts();
    await stub.tick();
    await until(async () => (await stub.deleteAttempts()) > attempts);
    await stub.idle();
    const [unconfirmed] = await live();
    expect(unconfirmed.stopped_at).toBeNull();
    expect(Number(await stub.armed())).toBeLessThanOrEqual(Number(unconfirmed.retry_at));
    expect((await label()).failures).toBe(counted.failures);
    await stub.refuseDelete(false);
    await overdue('retry_at', unconfirmed.name);
    await pass();
    expect((await label()).failures).toBe(Number(counted.failures) + 1);
    await container('stopped-first').stop();
    await container('stopped-first')
        .recreate()
        .catch(() => {});
    await container('stopped-first').start('jit', 'lite', 60_000);
    expect(await starts('stopped-first')).toEqual([]);
    await Promise.all([container('twice').start('jit', 'lite', 60_000), container('twice').start('jit', 'lite', 60_000)]);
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
    await stub.tick();
    expect(await stub.deleteAttempts()).toBe(1);

    await overdue('retry_at', first.name);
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
    const attempts = await stub.deleteAttempts();
    const expiring = stub.tick();
    await until(async () => (await stub.deleteAttempts()) > attempts);
    await container(second.name).exit();
    await stub.exited(String(second.name));
    expect((await launches())[1]).toMatchObject({ stopped_at: null, stop_requested_at: null, stop_reason: 'unclaimed_timeout' });
    expect((await launches())[1].exited_at).not.toBeNull();
    await stub.refuseDelete(true);
    await stub.releaseDelete();
    await expiring;
    await stub.idle();
    expect((await launches())[1]).toMatchObject({ stopped_at: null, stop_reason: 'unclaimed_timeout' });
    await stub.forgetRunner(Number(second.runner_id));
    await stub.refuseDelete(false);
    await overdue('retry_at', second.name);
    await stub.tick();
    expect((await launches())[1]).toMatchObject({ stop_reason: 'unclaimed_timeout', cleanup: 'absent' });
    expect(await label()).toBeUndefined();

    const third = (await launches())[2];
    await query('UPDATE launches SET pickup_by = 1, stop_by = 1 WHERE name = ?', String(third.name));
    await stub.tick();
    expect((await launches())[2]).toMatchObject({ stop_reason: 'unclaimed_timeout', cleanup: 'removed' });
    expect((await label()).failures).toBe(1);
});

test('one pass runs at a time and records every due stop before it waits on any of them', async () => {
    const { stub, send, launches, container, overdue, query, until } = await installation('serialized');
    await send(1);
    await send(2);
    const [first, second] = await launches();
    await send(1, running(first.runner_id));
    await overdue('stop_by', first.name);
    await query('UPDATE launches SET pickup_by = 1, stop_by = 1 WHERE name = ?', String(second.name));
    await container(first.name).holdStop();

    const slow = stub.tick();
    await until(async () => (await launches())[1].stopped_at !== null);
    const [stopping, stopped] = await launches();
    expect(stopping).toMatchObject({ stopped_at: null, stop_reason: 'lifetime_limit' });
    expect(stopping.stop_requested_at).not.toBeNull();
    expect(stopped.stop_reason).toBe('unclaimed_timeout');
    const passes = await stub.passCount();
    const joined = stub.join();
    await send(2);
    expect(await stub.passCount()).toBe(passes);
    await container(first.name).releaseStop();
    await Promise.all([slow, joined]);
    expect((await launches())[0].stopped_at).not.toBeNull();
    await stub.tick();
    expect(await query('SELECT misses FROM jobs WHERE job_id = 2')).toEqual([{ misses: 1 }]);
});

test('the lifetime deadline holds when probes and deletes hang or throw, and the alarm survives a failed pass', async () => {
    const { stub, send, query, launches, container, overdue, until } = await installation('lifetime');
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
    await until(async () => (await launches())[1].stopped_at !== null);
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
    await until(async () => (await launches())[2].stopped_at !== null);
    await stub.releaseDelete();
    await deleting;
    const [, , unremoved] = await launches();
    expect(unremoved.cleanup).toBeNull();
    expect(Number(await stub.armed())).toBeLessThanOrEqual(Number(unremoved.retry_at));
    await stub.refuseDelete(false);

    await stub.holdJit();
    const launching = send(4);
    await until(async () => (await launches()).length === 4);
    await send(4, done);
    await overdue('pickup_by', (await launches())[3].name);
    await stub.tick();
    expect((await launches())[3]).toMatchObject({ runner_id: null, stopped_at: null, stop_reason: null });
    await query('UPDATE launches SET pickup_by = 0, stop_by = 1 WHERE name = ?', String((await launches())[3].name));
    await stub.tick();
    expect(await reason(3)).toBe('lifetime_limit');
    await stub.releaseJit();
    await launching;
    expect(await container((await launches())[3].name).starts()).toEqual([]);
});

test('hung calls time out, and only an observed exit or a failed start counts as down', async () => {
    const { stub, send, query, launches, container, overdue, until, label, elapse } = await installation('hung');
    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 60, retries: 3 });
    await stub.limitCalls(300);
    await stub.holdJit();
    const waiting = send(1);
    await until(async () => (await launches()).length === 1);
    await overdue('pickup_by', (await launches())[0].name);
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ runner_id: null, stopped_at: null, stop_reason: null });
    await waiting;
    await stub.releaseJit();
    await stub.tick();
    expect((await launches())[0]).toMatchObject({ stop_reason: 'failed_to_start' });
    expect(await query('SELECT misses FROM jobs')).toEqual([{ misses: 0 }]);
    expect((await label()).failures).toBe(1);

    await stub.issueJit('test-late-rejection');
    await elapse();
    await send(2);
    const [, first, second] = await launches();
    expect(first).toMatchObject({ exited_at: null, stopped_at: null });
    await send(1, running(first.runner_id));

    await container(first.name).holdProbe();
    const stalled = stub.tick();
    await container(second.name).exit();
    await stub.exited(String(second.name));
    await stalled;
    await until(async () => (await launches())[2].stopped_at !== null);
    expect((await launches())[1].stopped_at).toBeNull();
    await container(first.name).releaseProbe();

    await stub.limitCalls(30_000);
    await stub.idle();
    await container(first.name).exit();
    await container(first.name).holdStop();
    const observing = stub.tick();
    await until(async () => (await launches())[1].stop_requested_at !== null);
    expect((await launches())[1]).toMatchObject({ stopped_at: null, stop_reason: 'lost' });
    expect((await launches())[1].exited_at).not.toBeNull();
    await container(first.name).releaseStop();
    await observing;
    expect((await launches())[1]).toMatchObject({ stop_reason: 'lost', stopped_at: expect.any(Number) });
});

test('a completed runner is only recorded as removed once GitHub confirms it', async () => {
    const { stub, send, launches, container, until } = await installation('confirmed');
    await send(1);
    const [{ name, runner_id }] = await launches();
    await send(1, running(runner_id));
    await stub.forgetRunner(Number(runner_id));
    await send(1, { ...done, runner_id });
    await container(name).exit();
    await stub.exited(String(name));
    await until(async () => (await launches())[0].cleanup !== null);
    expect((await launches())[0]).toMatchObject({ stop_reason: 'completed', cleanup: 'absent' });
    await stub.idle();
});

test('a container exit frees its slot at once and admits the next queued job', async () => {
    const { stub, send, query, launches, container, label, until } = await installation('installation');
    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 60, retries: 3 });
    const settled = async (index: number) => {
        await until(async () => Boolean((await launches())[index]?.runner_id));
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
    await container(second.name).holdStop();
    await container(second.name).exit();
    await until(async () => (await launches())[1].exited_at !== null);
    await Bun.sleep(5);
    await send(2, { ...running(second.runner_id), ...done, completed_at: new Date().toISOString() });
    expect((await launches())[1].stopped_at).toBeNull();
    await container(second.name).releaseStop();
    await settled(2);
    expect((await launches())[1]).toMatchObject({ stop_reason: 'lost' });
    expect((await launches()).filter((row) => row.stopped_at === null)).toHaveLength(1);

    const third = await settled(2);
    await container(third.name).exit();
    await until(async () => Boolean(await label()));
    expect((await launches())[2]).toMatchObject({ stop_reason: 'failed_to_start' });
    await send(3, running(third.runner_id));
    expect((await launches())[2]).toMatchObject({ stop_reason: 'lost' });
    expect((await label()).failures).toBe(0);
    await query("UPDATE launches SET stop_by = stopped_at, stop_reason = 'lost' WHERE name = ?", String(third.name));
    await send(3, running(third.runner_id));
    expect((await launches())[2]).toMatchObject({ stop_reason: 'lifetime_limit' });
});

test('a start Cloudflare refuses after accepting the call is a failed start, and a long lifetime still starts', async () => {
    const host = await boot();
    const { stub, send, launches, starts, container, label, closed } = await installation('installation', host);
    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 100_000, retries: 3 });
    await stub.issueJit('test-quota-refusal');
    await send(1);
    await closed();
    const [refused] = await launches();
    expect(refused).toMatchObject({ stop_reason: 'failed_to_start', cleanup: 'removed' });
    expect(await starts(refused.name)).toHaveLength(1);
    expect((await label()).failures).toBe(1);
    await container('long').start('jit', 'lite', 100_000 * 60_000);
    expect(await starts('long')).toHaveLength(1);
    await host.dispose();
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

const empty = { rows: 0, keys: [], alarm: null };
const emptyRunner = { keys: [], alarm: null };

test('a runner stops and erases itself at its deadline, whether or not it ever started', async () => {
    const { container, starts, until } = await installation('deadline');
    const erased = (name: string) => until(async () => Bun.deepEquals(await container(name).stored(), emptyRunner));

    await container('expiring').start('jit', 'lite', 60_000, Date.now() + 300);
    expect(await container('expiring').isRunning()).toBe(true);
    await erased('expiring');
    expect(await container('expiring').isRunning()).toBe(false);

    const stopBy = Date.now() + 300;
    await container('never-started').stop(stopBy);
    await container('never-started').start('late', 'lite', 60_000, stopBy);
    expect(await starts('never-started')).toEqual([]);
    await erased('never-started');
    await container('never-started').start('later', 'lite', 60_000, stopBy);
    expect(await starts('never-started')).toEqual([]);
    await erased('never-started');
});

test('a closed runner keeps its late-start guard until its deadline', async () => {
    const { stub, send, launches, starts, container, until } = await installation('closed-guard');
    await send(1);
    const [launch] = await launches();
    await send(1, running(launch.runner_id));
    await send(1, { ...done, runner_id: launch.runner_id });
    await until(async () => (await launches())[0].cleanup !== null);
    await stub.idle();
    await container(launch.name).start('late', 'lite', 60_000, Number(launch.stop_by));
    expect(await starts(launch.name)).toHaveLength(1);
    expect(await container(launch.name).stored()).toEqual({ keys: ['launch', 'stopped'], alarm: Number(launch.stop_by) });
});

test('uninstalling stops containers, then removes registrations, then the installation, and leaves nothing stored', async () => {
    const { stub, send, launches, container, until } = await installation('uninstall');
    await stub.install([repository.full_name]);
    await stub.watchRemovals();
    await send(1);
    await send(2);
    const [first, second] = await launches();
    await send(1, running(first.runner_id));

    await stub.refuseDelete(true);
    expect(await stub.uninstall().then(() => 'finished', String)).toContain('Runner is busy');
    expect([await container(first.name).isRunning(), await container(second.name).isRunning()]).toEqual([false, false]);
    expect(await stub.removed()).not.toContain('installation');
    await send(3);
    expect(await launches()).toHaveLength(2);

    await stub.refuseDelete(false);
    await stub.idle();
    expect(await stub.uninstall()).toEqual({ app: { owner: 'DefectiveCode', slug: 'runner-test', personal: false } });
    const removed = await stub.removed();
    expect(removed.at(-1)).toBe('installation');
    expect(removed.slice(0, -1).every((entry) => entry.endsWith('with 0 containers running'))).toBe(true);
    expect((await stub.deletions()).sort()).toEqual([first.runner_id, second.runner_id].map(Number).sort());

    await stub.exited(String(first.name));
    await until(async () => (await stub.stored()).alarm === null);
    expect(await stub.stored()).toEqual(empty);
    expect([await container(first.name).stored(), await container(second.name).stored()]).toEqual(
        [first, second].map((launch) => ({ keys: ['launch', 'stopped'], alarm: Number(launch.stop_by) }))
    );
    expect(await stub.webhookApp()).toBeUndefined();
});

test('uninstalling waits for a runner that is still launching', async () => {
    const { stub, send, launches, container, until } = await installation('uninstall-launching');
    await stub.install([repository.full_name]);
    await stub.holdJit();
    const sending = send(1);
    await until(async () => (await stub.requests()).length === 1);
    const [launch] = await launches();
    const uninstalling = stub.uninstall();
    await stub.releaseJit();
    await Promise.all([sending, uninstalling]);
    expect(await container(launch.name).isRunning()).toBe(false);
    await container(launch.name).start('late', 'lite', 60_000, Number(launch.stop_by));
    expect(await container(launch.name).isRunning()).toBe(false);
    expect((await container(launch.name).stored()).keys).toContain('stopped');
    expect((await stub.stored()).rows).toBe(0);
});

test('runner releases are checked on a tick at most once a day and reach the snapshot', async () => {
    const { stub, query } = await installation('releases');
    expect((await stub.snapshot(1)).installation.runnerSupport).toBeNull();
    for (let pass = 0; pass < 2; pass++) {
        await stub.makeTickDue();
        await stub.tick();
        await stub.releasesSettled();
    }
    expect(await stub.releaseCheckCount()).toBe(1);
    expect((await stub.snapshot(1)).installation.runnerSupport).toMatchObject({ latest: '999.0.0' });
    expect((await stub.snapshot(1)).installation.update).toMatchObject({ latest: '999.0.0', current: '1.0.0' });
    expect(await query('SELECT 1 FROM launches')).toEqual([]);
});

test('a hanging release check does not hold up the maintenance pass', async () => {
    const { stub } = await installation('releases-hang');
    await stub.holdReleases();
    await stub.makeTickDue();
    const passed = await Promise.race([stub.tick().then(() => 'passed'), Bun.sleep(3000).then(() => 'blocked')]);
    await stub.releaseReleases();
    await stub.releasesSettled();
    expect(passed).toBe('passed');
});

test('a failed release check keeps the last good result and waits at least an hour to retry', async () => {
    const { stub } = await installation('releases-fail');
    const check = async () => {
        await stub.makeTickDue();
        await stub.tick();
        await stub.releasesSettled();
    };
    await check();
    await stub.failReleases();
    await stub.expireReleaseCheck();
    await check();
    expect(await stub.releaseCheckCount()).toBe(2);
    expect((await stub.snapshot(1)).installation.runnerSupport).toMatchObject({ latest: '999.0.0' });
    expect(await stub.releaseCheckDueIn()).toBeGreaterThan(59 * 60_000);
    expect(await stub.releaseCheckDueIn()).toBeLessThanOrEqual(60 * 60_000);
    await check();
    expect(await stub.releaseCheckCount()).toBe(2);
});

test('once the built-in runner nears the end of support, new containers are told to download the latest and health says so', async () => {
    const { stub, send, launches, starts } = await installation('stale-image');
    await stub.seedReleases([{ version: '999.0.0', publishedAt: '2020-01-01T00:00:00Z', sha256: 'archive-digest' }]);
    await send(1);
    const [{ name }] = await launches();
    expect((await starts(name))[0].env).toMatchObject({
        RUNNER_DOWNLOAD_VERSION: '999.0.0',
        RUNNER_DOWNLOAD_SHA256: 'archive-digest',
        RUNNER_DOWNLOAD_SECONDS: '90',
        RUNNER_BUILT_IN_EXPIRED: '1',
    });
    expect((await stub.snapshot(1)).installation).toMatchObject({
        runnerVersion,
        runnerDownload: null,
        runnerSupport: { state: 'downloading', download: '999.0.0' },
    });
});

test('a runner’s reported output stays with a problem launch and is dropped once the runner completes its job', async () => {
    const host = await boot();
    const { stub, send, query, launches, container, until } = await installation('installation', host);
    const raw = async (name: unknown) =>
        (await (await storage(host, 'AdmissionCoordinator')).exec('SELECT log, exit_detail AS exit FROM launches WHERE name = ?', String(name)))[0];
    await send(1);
    await send(2);
    const [good, bad] = await launches();
    await container(good.name).post('good output');
    await container(bad.name).post('first report');
    await container(bad.name).skipReportWindow();
    await container(bad.name).post('\x1b[31mlast report\x1b[0m');
    expect(await raw(bad.name)).toEqual({ log: 'last report', exit: null });
    expect(await stub.runnerOutput(String(bad.name))).toEqual({ log: null, exit: null });

    await send(2, running(bad.runner_id));
    await container(bad.name).exit();
    await stub.exited(String(bad.name), 'The container exited with code 1.');
    await send(1, running(good.runner_id));
    await send(1, { ...done, runner_id: good.runner_id });
    await until(async () => (await launches()).every((row) => row.stopped_at !== null));
    await container(bad.name).skipReportWindow();
    await container(bad.name).post('too late');
    await stub.exited(String(good.name), 'The container exited with code 143.');
    expect(await stub.runnerOutput(String(good.name))).toEqual({ log: null, exit: null });
    await query('UPDATE launches SET exit_detail = ? WHERE name = ?', 'detail', String(good.name));
    await stub.makeTickDue();
    await stub.tick();
    expect(await raw(good.name)).toEqual({ log: null, exit: null });
    expect(await stub.runnerOutput(String(bad.name))).toEqual({ log: 'last report', exit: 'The container exited with code 1.' });
    await host.dispose();
});

test('a launch accepts only a posted report, once per window, capped at sixteen kilobytes', async () => {
    const host = await boot();
    const { send, launches, container } = await installation('installation', host);
    await send(1);
    const [{ name }] = await launches();
    const kept = async () => (await (await storage(host, 'AdmissionCoordinator')).exec('SELECT log FROM launches'))[0].log as string | null;
    expect(await container(name).post('', 'GET')).toBe(405);
    expect(await kept()).toBeNull();

    await container(name).post('é'.repeat(100_000));
    expect(new TextEncoder().encode((await kept())!).length).toBe(16 * 1024);
    await container(name).post('flood');
    expect(await kept()).not.toBe('flood');
    await container(name).skipReportWindow();
    await container(name).post('next window');
    expect(await kept()).toBe('next window');
    await host.dispose();
});

test('a runner that fell back to the built-in version is what health shows, until a download succeeds', async () => {
    const host = await boot();
    const { stub, send, launches, starts, container } = await installation('installation', host);
    await stub.saveSettings({ concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3 });
    await stub.seedReleases([{ version: '999.0.0', publishedAt: new Date(Date.now() - 55 * 86_400_000).toISOString(), sha256: 'digest' }]);
    await send(1);
    await send(2);
    const [first, second] = await launches();
    expect((await starts(first.name))[0].env).not.toHaveProperty('RUNNER_BUILT_IN_EXPIRED');
    const health = async () => (await stub.snapshot(1)).installation;

    await container(first.name).post('', 'POST', { 'X-Runner-Download': 'failed' });
    expect(await health()).toMatchObject({ runnerVersion, runnerDownload: { version: '999.0.0', downloaded: false } });
    await container(first.name).post('', 'POST', { 'X-Runner-Download': 'ok' });
    expect(await health()).toMatchObject({ runnerVersion, runnerDownload: { version: '999.0.0', downloaded: false } });
    await container(second.name).post('', 'POST', { 'X-Runner-Download': 'ok' });
    expect(await health()).toMatchObject({ runnerVersion: '999.0.0', runnerDownload: { version: '999.0.0', downloaded: true } });
    await host.dispose();
});

test('a release list cached without digests is read again at the next start rather than after a day', async () => {
    const { stub } = await installation('releases-stale');
    const check = async (owner: typeof stub) => {
        await owner.makeTickDue();
        await owner.tick();
        await owner.releasesSettled();
    };
    await check(stub);
    await stub.seedReleases([{ version: '999.0.0', publishedAt: new Date().toISOString() }]);
    await stub.restart().catch(() => {});
    const restarted = (await installation('releases-stale')).stub;
    await check(restarted);
    expect(await restarted.releaseCheckCount()).toBe(1);
});

test('a release that has become hidden keeps the last update on show', async () => {
    const { stub } = await installation('releases-hidden');
    const check = async () => {
        await stub.makeTickDue();
        await stub.tick();
        await stub.releasesSettled();
    };
    await check();
    await stub.hideProduct();
    await check();
    expect((await stub.snapshot(1)).installation.update).toMatchObject({ latest: '999.0.0' });
});

test('one report marked final is kept even inside the window, and only one', async () => {
    const host = await boot();
    const { send, launches, container } = await installation('installation', host);
    await send(1);
    const [{ name }] = await launches();
    const kept = async () => (await (await storage(host, 'AdmissionCoordinator')).exec('SELECT log FROM launches'))[0].log;
    const final = { 'X-Runner-Final': '1' };
    await container(name).post('periodic');
    await container(name).post('last words', 'POST', final);
    expect(await kept()).toBe('last words');
    await container(name).post('again', 'POST', final);
    await container(name).post('and again');
    expect(await kept()).toBe('last words');
    await container(name).skipReportWindow();
    await container(name).post('a second final', 'POST', final);
    expect(await kept()).toBe('last words');
    await host.dispose();
});

test('health shows what the latest reporting launch ran, even after the release plan has moved on', async () => {
    const host = await boot();
    const { stub, send, query, launches, container } = await installation('installation', host);
    await stub.saveSettings({ concurrent: 3, unclaimed: 5, lifetime: 60, retries: 3 });
    const release = (version: string, daysAgo: number) => ({
        version,
        publishedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
        sha256: 'digest',
    });
    await stub.seedReleases([release('998.0.0', 55)]);
    await send(1);
    await stub.seedReleases([release('999.0.0', 1), release('998.0.0', 55)]);
    await send(2);
    await send(3);
    await query('UPDATE launches SET launched_at = launched_at + rowid * 1000');
    const [onA, onB, newest] = await launches();
    const health = async () => (await stub.snapshot(1)).installation;

    await container(onA.name).post('', 'POST', { 'X-Runner-Download': 'ok' });
    expect(await health()).toMatchObject({
        runnerVersion: '998.0.0',
        runnerDownload: { version: '998.0.0', downloaded: true },
        runnerSupport: { latest: '999.0.0', download: '999.0.0' },
    });
    await container(newest.name).post('', 'POST', { 'X-Runner-Download': 'failed' });
    expect(await health()).toMatchObject({ runnerVersion, runnerDownload: { version: '999.0.0', downloaded: false } });
    await container(onB.name).post('', 'POST', { 'X-Runner-Download': 'ok' });
    expect(await health()).toMatchObject({ runnerVersion, runnerDownload: { downloaded: false } });
    await host.dispose();
});

test('launches recorded in the same instant are ordered by row, so a later one is not overwritten by an earlier report', async () => {
    const host = await boot();
    const { stub, send, query, launches, container } = await installation('installation', host);
    await stub.saveSettings({ concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3 });
    await stub.seedReleases([{ version: '999.0.0', publishedAt: new Date(Date.now() - 55 * 86_400_000).toISOString(), sha256: 'digest' }]);
    await send(1);
    await send(2);
    await query('UPDATE launches SET launched_at = 5');
    const [earlier, later] = await launches();
    await container(later.name).post('', 'POST', { 'X-Runner-Download': 'ok' });
    await container(earlier.name).post('', 'POST', { 'X-Runner-Download': 'failed' });
    expect((await stub.snapshot(1)).installation.runnerDownload).toEqual({ version: '999.0.0', downloaded: true });
    await host.dispose();
});
