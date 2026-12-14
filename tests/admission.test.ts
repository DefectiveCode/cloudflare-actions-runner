import { RequestError } from '@octokit/request-error';
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { queuedRows, result } from '../app/lib/activity';
import { limitsSchema, releaseLimits } from '../app/lib/limits';
import { connectGitHub, rateLimitDelay } from '../app/server/github';
import type { AdmissionCoordinator, TestContainer } from './fixture';
import { fakeGitHub, privateKey } from './github-api';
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
    await stub.recordRun('run', repository, { id: 42, run_attempt: 1, head_repository: repository, pull_requests: [] } as never);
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
    await stub.saveSettings({ concurrent: 20, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 20, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 8, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    const settings = { concurrent: 5, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null };
    await stub.saveSettings(settings);
    await stub.failJit(1000);
    await stub.backfill([{ repository, runs: [], jobs: [1, 2, 3, 4, 5].map((id) => ({ ...workflowJob, id })) as never }]);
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
    await stub.saveSettings({ concurrent: 1, unclaimed: 2, lifetime: 60, retries: 1, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 1, unclaimed: 2, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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

    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 3, unclaimed: 2, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 2, unclaimed: 2, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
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
    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 100_000, retries: 3, forks: false, spendingCap: null });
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

    await stub.saveSettings({ concurrent: 1, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
    await send(1);
    expect(await launches()).toEqual(before);

    await stop(before[0].name);
    await send(1);
    expect(await launches()).toHaveLength(2);

    await stop(before[1].name);
    await send(1);
    expect(await launches()).toHaveLength(3);

    const renamed = { ...repository, full_name: 'DefectiveCode/renamed' };
    await stub.recordRun('renamed', renamed, { id: 42, run_attempt: 1, head_repository: repository, pull_requests: [] } as never);
    await stub.saveSettings({ concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
    expect(await launches()).toHaveLength(4);
    expect((await stub.requests()).at(-1)!.repo).toBe('renamed');

    await stub.saveSettings({ concurrent: 3, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null });
    for (const row of await launches()) await stop(row.name);
    await stub.backfill([{ repository: renamed, runs: [], jobs: [] }]);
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
    await stub.saveSettings({ ...releaseLimits, concurrent: 2 });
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

test('a restart preserves cached runner releases until the next daily check', async () => {
    const { stub } = await installation('releases-restart');
    const check = async (owner: typeof stub) => {
        await owner.makeTickDue();
        await owner.tick();
        await owner.releasesSettled();
    };
    await check(stub);
    expect(await stub.releaseCheckCount()).toBe(1);
    expect(await stub.restart().catch((error: Error) => error)).toBeInstanceOf(Error);
    const { stub: restarted } = await installation('releases-restart');
    await check(restarted);
    expect(await restarted.releaseCheckCount()).toBe(0);
    expect((await restarted.snapshot(1)).installation.runnerSupport).toMatchObject({ latest: '999.0.0' });
    await restarted.expireReleaseCheck();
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
    await stub.saveSettings({ ...releaseLimits, concurrent: 3 });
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
    await stub.saveSettings({ ...releaseLimits, concurrent: 2 });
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

const forkRun = (id: number, headRepoId: number) =>
    ({ id, run_attempt: 1, event: 'pull_request', head_repository: { id: headRepoId }, pull_requests: [] }) as never;

test('a job waits for its run, and a forked pull request gets no runner until forks are allowed', async () => {
    const { stub, send, launches } = await installation('forks');
    await stub.awaitRuns();
    await send(1, { run_id: 1, labels: ['cloudflare=1/runner=lite'] });
    await send(2, { run_id: 2, labels: ['cloudflare=2/runner=lite'] });
    expect(await launches()).toEqual([]);
    expect((await stub.snapshot(1)).blocked).toEqual([]);

    await stub.recordRun('own-run', repository, forkRun(1, repository.id));
    await stub.recordRun('fork-run', repository, forkRun(2, 555));
    expect((await launches()).map((row) => row.label)).toEqual(['cloudflare=1/runner=lite']);
    const blocked = await stub.snapshot(1);
    expect(blocked.blocked).toEqual([2]);
    expect(queuedRows(blocked).find(({ job }) => job.id === 2)!.state).toBe('blocked');

    await stub.saveSettings({ ...releaseLimits, forks: true });
    expect((await launches()).map((row) => row.label)).toEqual(['cloudflare=1/runner=lite', 'cloudflare=2/runner=lite']);
    expect((await stub.snapshot(1)).blocked).toEqual([]);
});

test('a backfilled run unblocks a job whose run event never arrived, and a fork run stays blocked', async () => {
    const { stub, launches } = await installation('forks-backfill');
    await stub.awaitRuns();
    const jobs = [1, 2].map((id) => ({ ...workflowJob, id, run_id: id, labels: [`cloudflare=${id}/runner=lite`] }));
    await stub.backfill([{ repository, runs: [forkRun(1, repository.id), forkRun(2, 555)], jobs: jobs as never }]);
    expect((await launches()).map((row) => row.label)).toEqual(['cloudflare=1/runner=lite']);
    expect((await stub.snapshot(1)).blocked).toEqual([2]);
});

const spent = (query: (sql: string, ...values: (string | number)[]) => Promise<unknown>, name: string, from: string, hours: number) =>
    query(
        "INSERT INTO launches (name, repo_id, label, profile, launched_at, started_at, pickup_by, stop_by, stopped_at) VALUES (?, 1, 'spent', 'standard-4', ?, ?, 0, 0, ?)",
        name,
        Date.parse(from),
        Date.parse(from),
        Date.parse(from) + hours * 3_600_000
    );

test('the monthly cap holds queued jobs until the UTC month rolls over or the cap is raised', async () => {
    const host = await boot();
    const { stub, send, query, launches } = await installation('cap', host);
    const started = async () => (await launches()).filter((row) => row.label !== 'spent');
    await stub.setClock('2026-12-31T23:00:00Z');
    await stub.saveSettings({ ...releaseLimits, spendingCap: 0.5 });
    await spent(query, 'november', '2026-11-30T00:00:00Z', 10);
    await spent(query, 'crossing-in', '2026-11-30T23:00:00Z', 1.5);
    await send(1);
    expect(await started()).toHaveLength(1);

    await spent(query, 'more', '2026-12-31T21:00:00Z', 1);
    await send(2);
    expect(await started()).toHaveLength(1);
    expect(await query('SELECT status, misses FROM jobs WHERE job_id = 2')).toEqual([{ status: 'queued', misses: 0 }]);

    await stub.saveSettings({ ...releaseLimits, spendingCap: 100 });
    expect(await started()).toHaveLength(2);

    await stub.saveSettings({ ...releaseLimits, concurrent: 3, spendingCap: 0.5 });
    await send(3);
    expect(await started()).toHaveLength(2);
    await stub.setClock('2027-01-01T00:00:00Z');
    await send(3);
    expect(await started()).toHaveLength(3);
    await host.dispose();
});

test('the snapshot reports month-to-date spend only while a cap is set', async () => {
    const { stub, query } = await installation('cap-snapshot');
    expect((await stub.snapshot(1)).spending).toBeNull();
    await stub.saveSettings({ ...releaseLimits, spendingCap: 1 });
    await spent(query, 'now', new Date().toISOString(), 1);
    const { spending } = await stub.snapshot(1);
    expect(spending!.cap).toBe(1);
    expect(spending!.spent).toBeCloseTo(0.40104, 4);
    expect(new Date(spending!.resetsAt).getUTCDate()).toBe(1);

    await query('INSERT INTO repositories (repo_id, full_name) VALUES (?, ?)', repository.id, repository.full_name);
    await stub.saveSettings({ ...releaseLimits, spendingCap: 0.1 });
    await stub.recordRun('own', repository, forkRun(42, repository.id));
    await stub.recordJob('held', repository, workflowJob as never);
    expect(queuedRows(await stub.snapshot(1)).map(({ state }) => state)).toEqual(['capped']);
});

test('the cap is optional and must be greater than zero', () => {
    const parse = (spendingCap: unknown) => limitsSchema.safeParse({ ...releaseLimits, spendingCap });
    expect([parse('').data?.spendingCap, parse(undefined).data?.spendingCap, parse('12.50').data?.spendingCap]).toEqual([null, null, 12.5]);
    expect([parse('0').success, parse(-1).success, parse('abc').success]).toEqual([false, false, false]);
});

test('registrations stay under the five minute budget and the rest launch once it frees', async () => {
    const host = await boot();
    const { stub, send, live } = await installation('pacing', host);
    const at = Date.parse('2027-02-01T00:00:00Z');
    await stub.setClock('2027-02-01T00:00:00Z');
    await stub.saveSettings({ ...releaseLimits, concurrent: 5 });
    await stub.seedRegistrations(1199, at - 60_000);
    for (let id = 1; id <= 3; id++) await send(id);
    expect(await live()).toHaveLength(1);
    await stub.setClock('2027-02-01T00:03:59Z');
    await send(3);
    expect(await live()).toHaveLength(1);
    await stub.setClock('2027-02-01T00:04:00Z');
    await send(3);
    expect(await live()).toHaveLength(3);
    await host.dispose();
});

test('a rate-limited registration is not a runner problem and waits for the time GitHub asks', async () => {
    const host = await boot();
    const { stub, send, launches, label } = await installation('throttled', host);
    await stub.setClock('2027-02-01T00:00:00Z');
    await stub.throttleJit(403, { 'retry-after': '120' });
    await send(1);
    expect(await launches()).toEqual([]);
    expect(await label()).toBeUndefined();
    expect(await stub.armed()).toBe(Date.parse('2027-02-01T00:02:00Z'));

    await stub.throttleJit();
    await stub.setClock('2027-02-01T00:01:59Z');
    await send(1);
    expect(await stub.requests()).toHaveLength(1);
    await stub.setClock('2027-02-01T00:02:00Z');
    await send(1);
    expect(await launches()).toHaveLength(1);
    await host.dispose();
});

test('only rate limit answers delay registrations', () => {
    const answer = (status: number, headers: Record<string, string> = {}, message = 'refused') =>
        rateLimitDelay(
            new RequestError(message, status, {
                request: { method: 'POST', url: 'https://api.github.com', headers: {} },
                response: { status, url: 'https://api.github.com', headers, data: {} },
            })
        );
    expect(answer(429, { 'retry-after': '30' })).toBe(30_000);
    expect(answer(429)).toBe(60_000);
    expect(answer(403, {}, 'You have exceeded a secondary rate limit')).toBe(60_000);
    const reset = Math.floor(Date.now() / 1000) + 600;
    expect(answer(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) })).toBeGreaterThan(590_000);
    expect([answer(403, {}, 'Resource not accessible by integration'), answer(500), rateLimitDelay(new Error('Call timed out'))]).toEqual([
        undefined,
        undefined,
        undefined,
    ]);
});

const delivery = (id: number, minutesAgo: number, changes: object = {}) => ({
    id,
    guid: `guid-${id}`,
    delivered_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    redelivery: false,
    status_code: 502,
    event: 'workflow_job',
    ...changes,
});

test('a tick redelivers each failed delivery of our events once and remembers how far it looked', async () => {
    const { stub } = await installation('redelivery');
    const pass = async () => {
        await stub.makeTickDue();
        await stub.tick();
        return stub.redeliveries();
    };
    await stub.recordDeliveries([
        delivery(1, 5 * 24 * 60),
        delivery(2, 40),
        delivery(3, 30, { status_code: 204 }),
        delivery(4, 25, { event: 'push' }),
        delivery(5, 20, { event: 'workflow_run', status_code: 0 }),
        delivery(6, 15),
        delivery(7, 14, { guid: 'guid-6', redelivery: true, status_code: 204 }),
    ]);
    const first = await pass();
    expect(first.redelivered).toEqual([2, 5]);
    expect(Date.now() - first.cursor!).toBeGreaterThanOrEqual(60_000);
    const second = await pass();
    expect(second.redelivered).toEqual([2, 5]);
    expect(second.pending).toEqual([]);
    expect(second.listedSince.at(-1)).toBe(first.cursor!);
});

test('one pass redelivers a bounded batch and the next continues from it', async () => {
    const { stub } = await installation('redelivery-batches');
    await stub.recordDeliveries(Array.from({ length: 60 }, (_, index) => delivery(index + 1, 120 - index)));
    const pass = async () => {
        await stub.makeTickDue();
        await stub.tick();
        return (await stub.redeliveries()).redelivered;
    };
    expect(await pass()).toHaveLength(50);
    const all = await pass();
    expect(all).toHaveLength(60);
    expect(new Set(all).size).toBe(60);
});

test('a runner that takes a job from another run is stopped, removed and reported, without an immediate replacement', async () => {
    const { stub, send, launches, label, container, until } = await installation('mismatch');
    await stub.saveSettings({ ...releaseLimits, concurrent: 1 });
    await send(1);
    const [{ name, runner_id }] = await launches();
    const taken = { run_id: 777, labels: ['cloudflare=42/runner=standard-3'], runner_name: name };

    await send(8, { ...running(runner_id), ...taken, runner_name: 'GitHub Actions 2' });
    expect((await launches())[0]).toMatchObject({ stop_requested_at: null, stop_reason: null });

    await send(9, { ...running(runner_id), ...taken });
    await until(async () => (await launches())[0].cleanup !== null);
    await stub.idle();
    expect(await container(name).isRunning()).toBe(false);
    expect(await stub.deletions()).toEqual([Number(runner_id)]);
    expect(await label()).toEqual({ failures: 1, backoff: 30_000 });

    await send(9, { ...done, ...taken, runner_id, conclusion: 'failure' });
    expect(await launches()).toHaveLength(1);
    expect((await label()).failures).toBe(1);
    expect((await stub.snapshot(1)).launches.map((launch) => launch.stopReason)).toEqual(['mismatched']);
});

test('a runner that takes a job from a blocked fork is stopped and the job counts as a runner problem', async () => {
    const { stub, send, launches, until } = await installation('mismatch-fork');
    await stub.saveSettings({ ...releaseLimits, forks: true });
    await stub.recordRun('fork-run', repository, forkRun(42, 555));
    await send(1);
    const [{ name, runner_id }] = await launches();
    await stub.saveSettings(releaseLimits);

    const completed = { ...running(runner_id), ...done, runner_id, runner_name: name, steps: [{ name: 'Run', number: 1, status: 'in_progress' }] };
    await send(1, completed);
    await until(async () => (await launches())[0].stopped_at !== null);
    await stub.idle();
    const snapshot = await stub.snapshot(1);
    expect(snapshot.launches.map((launch) => launch.stopReason)).toEqual(['mismatched']);
    expect(result(snapshot.jobs[0], snapshot.launches[0])).toBe('Runner problem');
});

test('a queued run listed by GitHub is backfilled with its attempt and fork flag', async () => {
    const { stub, query } = await installation('backfill-rest');
    const github = fakeGitHub();
    const fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init?: RequestInit) => {
        const response = await github.handle(new Request(input, init));
        return Object.defineProperty(response, 'url', { value: input });
    }) as typeof fetch);
    const queued = await connectGitHub({ appId: 7, privateKey: privateKey('pkcs8'), installationId: 99 }).queuedJobs();
    fetched.mockRestore();

    await stub.backfill(queued);
    expect(await query('SELECT run_id, attempt, fork FROM runs ORDER BY run_id')).toEqual([
        { run_id: 5, attempt: 1, fork: 0 },
        { run_id: 6, attempt: 1, fork: 0 },
    ]);
});

const runOf = (id: number, headRepoId: number | null, changes: object = {}) =>
    ({
        id,
        run_attempt: 1,
        event: 'pull_request',
        head_repository: headRepoId === null ? null : { id: headRepoId },
        pull_requests: [],
        ...changes,
    }) as never;

test('only pull request events can be forks, and the latest attempt decides', async () => {
    const { stub, send, launches } = await installation('fork-events');
    await stub.awaitRuns();
    await stub.saveSettings({ ...releaseLimits, concurrent: 9 });
    await stub.recordRun('push', repository, runOf(1, null, { event: 'push' }));
    await stub.recordRun('gone', repository, runOf(2, null));
    await stub.recordRun('review', repository, runOf(3, 555, { event: 'pull_request_review' }));
    await stub.recordRun('first', repository, runOf(4, repository.id));
    await stub.recordRun('second', repository, runOf(4, 555, { run_attempt: 2 }));
    for (const id of [1, 2, 3, 4]) await send(id, { run_id: id, labels: [`cloudflare=${id}/runner=lite`] });

    expect((await launches()).map((row) => row.label)).toEqual(['cloudflare=1/runner=lite']);
    expect((await stub.snapshot(1)).blocked).toEqual([2, 3, 4]);
});

test('a replayed or late event never relabels a runner that already stopped', async () => {
    const { send, launches, query } = await installation('historical');
    await send(1);
    const [{ name, runner_id }] = await launches();
    await query("UPDATE launches SET claimed_at = 1, stopped_at = 2, stop_reason = 'completed'");
    await send(9, { ...running(runner_id), run_id: 777, runner_name: name });
    expect((await launches())[0]).toMatchObject({ stop_reason: 'completed', stopped_at: 2 });
});

test('fork metadata that arrives after a runner claimed the job stops that runner', async () => {
    const { stub, send, launches, container, until } = await installation('late-fork');
    await send(1);
    const [{ name, runner_id }] = await launches();
    await send(1, { ...running(runner_id), runner_name: name });
    expect(await container(name).isRunning()).toBe(true);

    await stub.recordRun('late', repository, runOf(42, 555));
    await until(async () => (await launches())[0].stopped_at !== null);
    await stub.idle();
    expect(await container(name).isRunning()).toBe(false);
    expect((await launches())[0].stop_reason).toBe('mismatched');
});

test('a recovered completed delivery stops its runner, after failing once', async () => {
    const { stub, send, launches, container, until } = await installation('redelivery-completed');
    await send(1);
    const [{ name, runner_id }] = await launches();
    await send(1, running(runner_id));
    await stub.carry('guid-1', { ...workflowJob, id: 1, ...running(runner_id), ...done, runner_id });
    await stub.recordDeliveries([delivery(1, 20)]);
    await stub.failDeliveries(['guid-1']);
    const pass = async () => {
        await stub.makeTickDue();
        await stub.tick();
    };

    await pass();
    expect((await launches())[0].stopped_at).toBeNull();
    await stub.failDeliveries([]);
    await pass();
    await until(async () => (await launches())[0].stopped_at !== null);
    await stub.idle();
    expect(await container(name).isRunning()).toBe(false);
    expect((await stub.redeliveries()).redelivered).toEqual([1, 1]);
});

test('a scan cut short resumes from its page before the check point moves', async () => {
    const { stub } = await installation('redelivery-pages');
    await stub.pageDeliveries(2);
    await stub.recordDeliveries([delivery(1, 50), delivery(2, 40), delivery(3, 30, { status_code: 204 }), delivery(4, 20, { status_code: 204 })]);
    const pass = async () => {
        await stub.makeTickDue();
        await stub.tick();
        return stub.redeliveries();
    };

    const partial = await pass();
    expect(partial.redelivered).toEqual([]);
    expect(partial.cursor).toBe(0);
    const resumed = await pass();
    expect(resumed.redelivered).toEqual([1, 2]);
    expect(resumed.cursor).toBeGreaterThan(Date.now() - 25 * 60_000);
});

test('a failed redelivery is tried again, and a refused one does not stop the rest', async () => {
    const { stub } = await installation('redelivery-retry');
    const pass = async () => {
        await stub.makeTickDue();
        await stub.tick();
        return (await stub.redeliveries()).redelivered;
    };
    await stub.recordDeliveries([delivery(1, 40), delivery(2, 30), delivery(3, 29, { guid: 'guid-2', redelivery: true, status_code: 302 })]);
    await stub.refuseRedelivery(1);
    expect(await pass()).toEqual([2]);
});

test('a cap reached while GitHub registers the runner keeps its container from starting', async () => {
    const { stub, send, query, launches, starts, live, until } = await installation('cap-recheck');
    await stub.saveSettings({ ...releaseLimits, spendingCap: 0.1 });
    await stub.holdJit();
    const sending = send(1);
    await until(async () => (await stub.requests()).length === 1);
    await query(
        "INSERT INTO launches (name, repo_id, label, profile, launched_at, pickup_by, stop_by, stopped_at) VALUES ('spent', 1, 'spent', 'standard-4', ?, 0, 0, ?)",
        Date.now() - 1000,
        Date.now() + 3_600_000
    );
    await stub.markStarted('spent');
    await stub.releaseJit();
    await sending;

    const refused = (await launches())[0];
    expect(await starts(refused.name)).toEqual([]);
    expect(await live()).toEqual([]);
    expect(await query('SELECT status, misses FROM jobs')).toEqual([{ status: 'queued', misses: 0 }]);
    await stub.tick();
    expect(await stub.deletions()).toEqual([1]);
    expect((await stub.snapshot(1)).launches.filter((launch) => launch.stopReason !== null)).toEqual([]);
});

test('a runner crossing into a new month counts only its time inside that month', async () => {
    const host = await boot();
    const { stub, send, query, live } = await installation('proration', host);
    await stub.setClock('2027-01-01T00:30:00Z');
    await stub.saveSettings({ ...releaseLimits, concurrent: 5, spendingCap: 0.5 });
    await query(
        "INSERT INTO launches (name, repo_id, label, profile, launched_at, pickup_by, stop_by) VALUES ('crossing', 1, 'spent', 'standard-4', ?, 9e15, 9e15)",
        Date.parse('2026-12-31T12:00:00Z')
    );
    await stub.markStarted('crossing');
    await send(1);
    expect(await live()).toHaveLength(2);
    await stub.setClock('2027-01-01T01:30:00Z');
    await send(2);
    expect(await live()).toHaveLength(2);
    await host.dispose();
});

test('a registration GitHub rate limits still counts against the window', async () => {
    const host = await boot();
    const { stub, send, live } = await installation('pacing-requests', host);
    await stub.setClock('2027-02-01T00:00:00Z');
    await stub.seedRegistrations(1199, Date.parse('2027-02-01T00:00:00Z'));
    await stub.throttleJit(429, { 'retry-after': '60' });
    await send(1);
    await stub.throttleJit();
    await stub.setClock('2027-02-01T00:02:00Z');
    await send(1);
    expect(await live()).toEqual([]);
    await stub.setClock('2027-02-01T00:05:00Z');
    await send(1);
    expect(await live()).toHaveLength(1);
    await host.dispose();
});

test('unreadable rate limit headers fall back to a minute', () => {
    const answer = (headers: Record<string, string>) =>
        rateLimitDelay(
            new RequestError('refused', 403, {
                request: { method: 'POST', url: 'https://api.github.com', headers: {} },
                response: { status: 403, url: 'https://api.github.com', headers, data: {} },
            })
        );
    expect([
        answer({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }),
        answer({ 'retry-after': '-5' }),
        answer({ 'x-ratelimit-remaining': '0' }),
        answer({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1' }),
    ]).toEqual([60_000, 60_000, 60_000, 60_000]);
});
