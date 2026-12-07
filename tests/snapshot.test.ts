import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import {
    boardRuns,
    type Board,
    buckets,
    claimedLaunches,
    conclusions,
    cost,
    finishedLingerMs,
    idleRunners,
    isProblem,
    periodRecords,
    queuedRows,
    result,
    runKey,
    summarize,
    totalCost,
    type Snapshot,
} from '../app/lib/activity';
import { runnerLabel, runnerVersion } from '../app/lib/cloudflare';
import type { TestCoordinator } from './fixture';
import { repository, workflowJob, workflowRun } from './payloads';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), { durableObjects: { CONTROLLER: { className: 'TestCoordinator', useSQLite: true } } });
    await runtime.ready;
});
afterAll(() => runtime.dispose());

const midnight = new Date().setUTCHours(0, 0, 0, 0);
const at = (daysAgo: number, seconds = 0) => midnight - daysAgo * 86_400_000 + seconds * 1000;
const iso = (time: number) => new Date(time).toISOString();
const queued = (data: Snapshot) => queuedRows(data).map(({ job, state }) => [job.id, state]);

type JobSeed = { run?: number; attempt?: number; runner?: number; queued: number; completed?: number; conclusion?: string; name?: string };
type LaunchSeed = { runner?: number; launched: number; claimed?: boolean; stopped?: number; reason?: string };

async function installation(name: string) {
    const stub = (await coordinator(runtime, name)) as unknown as TestCoordinator;
    const query = async (sql: string, ...values: (string | number | null)[]) =>
        (await storage(runtime, 'TestCoordinator', name)).exec(sql, ...(values as string[]));
    const job = (id: number, { run = id, attempt = 1, runner, queued, completed, conclusion, name = 'Build' }: JobSeed) =>
        stub.recordJob(`job-${id}`, repository, {
            ...workflowJob,
            id,
            run_id: run,
            run_attempt: attempt,
            name,
            labels: [runnerLabel(run, 'standard-3')],
            status: completed ? 'completed' : runner ? 'in_progress' : 'queued',
            conclusion: completed ? (conclusion ?? 'success') : null,
            created_at: iso(queued),
            started_at: runner ? iso(queued + 30_000) : null,
            completed_at: completed ? iso(completed) : null,
            runner_id: runner ?? null,
        } as never);
    const run = (id: number, branch: string, changes: { attempt?: number; sha?: string; pr?: number; title?: string } = {}) =>
        stub.recordRun(`run-${id}-${changes.attempt ?? 1}`, repository, {
            ...workflowRun,
            id,
            run_attempt: changes.attempt ?? 1,
            head_branch: branch,
            head_sha: changes.sha ?? workflowRun.head_sha,
            display_title: changes.title ?? 'Tidy up',
            pull_requests: changes.pr ? [{ ...workflowRun.pull_requests[0], number: changes.pr }] : [],
        } as never);
    const launch = (id: string, { runner, launched, claimed = false, stopped, reason }: LaunchSeed) =>
        query(
            `INSERT INTO launches (name, repo_id, label, runner_id, profile, launched_at, pickup_by, stop_by, claimed_at, stopped_at, stop_reason, cleanup)
            VALUES (?, ?, 'label', ?, ?, ?, ?, ?, ?, ?, ?, 'removed')`,
            id,
            repository.id,
            runner ?? null,
            'standard-3',
            launched,
            launched + 300_000,
            launched + 3_600_000,
            claimed ? launched + 20_000 : null,
            stopped ?? null,
            reason ?? null
        );
    const snapshot = async (days: number) => (await stub.snapshot(days)) as unknown as Snapshot;
    return { stub, query, job, run, launch, snapshot };
}

test('card totals equal the chart sums and history rows for each period', async () => {
    const { job, launch, snapshot } = await installation('totals');
    const seed = async (id: number, queued: number, conclusion: string, reason = 'completed', launched = queued + 5_000) => {
        const completed = queued + 200_000;
        await job(id, { runner: id, queued, completed, conclusion });
        await launch(`runner-${id}`, {
            runner: id,
            launched,
            claimed: true,
            stopped: reason === 'lost' ? completed - 1_000 : completed + 4_000,
            reason,
        });
    };
    await seed(1, at(1, 3600), 'success');
    await seed(2, at(1, 7200), 'timed_out');
    await seed(3, at(3), 'cancelled');
    await seed(4, at(4), 'failure', 'lost');
    await seed(5, at(6, 5), 'success', 'completed', at(7, 86_390));
    await seed(6, at(20), 'success');
    await seed(10, at(7, 86_340), 'success', 'completed', at(6, 60));
    await launch('unused', { launched: at(2), stopped: at(2, 300), reason: 'unclaimed_timeout' });
    await job(7, { queued: at(2), completed: at(2, 60), conclusion: 'cancelled' });
    await job(8, { queued: at(2), completed: at(2, 60), conclusion: 'skipped' });
    await job(9, { queued: at(20), completed: at(20, 60), conclusion: 'cancelled' });

    const later = Date.now() + 3_600_000;
    await job(11, { queued: later, completed: later + 60_000, conclusion: 'cancelled' });
    await job(12, { queued: later });

    const data = await snapshot(7);
    expect(data.jobs.map(({ id }) => id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 7, 10, 12]);
    expect(periodRecords(data, 7).jobs.map(({ id }) => id)).not.toContain(12);
    const [first] = buckets(periodRecords(data, 7), data.snapshotAt, 7, data.timeZone);
    expect(first).toMatchObject({ run: 1, succeeded: 1 });
    expect(data.jobs.find(({ id }) => id === 7)).toMatchObject({ status: 'completed', runnerId: null, runnerName: null });
    expect(data.installation).toEqual({
        organization: 'DefectiveCode',
        appSlug: null,
        repositories: [],
        runnerVersion,
        runnerSupport: null,
        runnerDownload: null,
        update: null,
        lastJobs: { [repository.full_name]: iso(Math.max(later, at(1, 3600))) },
    });
    expect(await Bun.file('container/Dockerfile').text()).toContain(`actions-runner:${runnerVersion}@`);
    for (const days of [1, 7, 30]) {
        const records = periodRecords(days === 30 ? await snapshot(30) : data, days);
        const cards = summarize(records, data.snapshotAt);
        const chart = buckets(records, data.snapshotAt, days, data.timeZone);
        const sum = (key: 'run' | 'succeeded' | 'failed' | 'canceled' | 'problems' | 'cost') =>
            chart.reduce((total, bucket) => total + bucket[key], 0);
        for (const key of ['run', 'succeeded', 'failed', 'canceled', 'problems'] as const)
            expect([days, key, sum(key)]).toEqual([days, key, cards[key]]);
        expect(sum('cost')).toBeCloseTo(cards.cost, 10);
        const claimed = claimedLaunches(records.launches);
        const history = records.jobs.filter(({ status }) => status === 'completed').map((row) => result(row, claimed.get(row.id)));
        expect(history).toHaveLength(cards.run);
        expect(history.filter((value) => value === 'Succeeded')).toHaveLength(cards.succeeded);
        expect(history.filter((value) => value === 'Job failed')).toHaveLength(cards.failed);
    }
    expect(summarize(periodRecords(data, 7), data.snapshotAt)).toMatchObject({ run: 6, succeeded: 2, failed: 1, canceled: 2, problems: 2 });
    expect(summarize(periodRecords(await snapshot(30), 30), data.snapshotAt)).toMatchObject({ run: 9, succeeded: 4, canceled: 3, problems: 2 });
    expect(Object.keys(conclusions).map((conclusion) => result({ ...data.jobs[0], conclusion }, undefined))).toEqual([
        'Succeeded',
        'Succeeded',
        'Job failed',
        'Job failed',
        'Job failed',
        'Canceled',
        'Canceled',
        'Canceled',
    ]);
});

test('stop reasons are classified at read time, stalled work is listed and cost runs from launch to stop', async () => {
    const { stub, query, job, launch, snapshot } = await installation('reasons');
    const claimed = async (id: number, reason: string, completedAfterStop: boolean, conclusion = 'failure') => {
        await job(id, { runner: id, queued: at(1), completed: at(1, completedAfterStop ? 700 : 500), conclusion });
        await launch(`runner-${id}`, { runner: id, launched: at(1), claimed: true, stopped: at(1, 600), reason });
    };
    await claimed(1, 'lifetime_limit', true);
    await claimed(2, 'lifetime_limit', false, 'success');
    await claimed(3, 'lost', true);
    await claimed(4, 'completed', false);
    await launch('failed', { launched: at(1), stopped: at(1, 90), reason: 'failed_to_start' });
    await launch('unclaimed', { launched: at(1), stopped: at(1, 300), reason: 'unclaimed_timeout' });
    await launch('live', { runner: 20, launched: Date.now() - 60_000, reason: 'unclaimed_timeout' });
    await launch('booting', { launched: Date.now() - 30_000 });
    await job(5, { queued: at(1) });
    await job(6, { queued: at(1) });
    await query('UPDATE jobs SET misses = 4 WHERE job_id = 5');
    await query('INSERT INTO labels (repo_id, label, failures) SELECT repo_id, label, 4 FROM jobs WHERE job_id = 6');

    const data = await snapshot(7);
    const launches = Object.fromEntries(data.launches.map((entry) => [entry.id, entry]));
    const outcome = (id: number) =>
        result(
            data.jobs.find((row) => row.id === id)!,
            launches[`runner-${id}`]
        );
    expect([launches['runner-1'].stopReason, outcome(1)]).toEqual(['lifetime_limit', 'Runner problem']);
    expect([launches['runner-2'].stopReason, outcome(2)]).toEqual(['completed', 'Succeeded']);
    expect([launches['runner-3'].stopReason, outcome(3)]).toEqual(['lost', 'Runner problem']);
    expect([launches['runner-4'].stopReason, outcome(4)]).toEqual(['completed', 'Job failed']);
    expect(launches.failed).toMatchObject({ stopReason: 'failed_to_start', jobId: null, repository: repository.full_name });
    expect(launches.unclaimed).toMatchObject({ stopReason: 'unclaimed_timeout', jobId: null, claimedAt: null });
    expect(launches.live).toMatchObject({ stopReason: null, stoppedAt: null });
    expect(
        data.launches
            .filter(isProblem)
            .map(({ id }) => id)
            .sort()
    ).toEqual(['failed', 'runner-1', 'runner-3', 'unclaimed']);
    expect(data.liveRunners).toEqual([
        { launchId: 'live', label: 'label', state: 'waiting' },
        { launchId: 'booting', label: 'label', state: 'starting' },
    ]);
    expect(data.stalled).toEqual([
        { repository: repository.full_name, label: runnerLabel(5, 'standard-3'), jobId: 5 },
        { repository: repository.full_name, label: runnerLabel(6, 'standard-3'), jobId: null },
    ]);
    expect(queued(data)).toEqual([
        [5, 'dropped'],
        [6, 'paused'],
    ]);
    expect(data.jobs.find(({ id }) => id === 1)).toMatchObject({
        createdAt: iso(at(1)),
        completedAt: iso(at(1, 700)),
        runnerName: 'runner-1',
        workflowName: workflowJob.workflow_name,
        branch: workflowJob.head_branch,
        headSha: workflowJob.head_sha,
    });

    expect(cost({ ...launches['runner-1'], stoppedAt: iso(at(1) + 1_400) }, data.snapshotAt)).toBeCloseTo(1.4 * 0.00006112, 10);
    expect(cost(launches['runner-1'], data.snapshotAt)).toBeCloseTo(600 * 0.00006112, 10);
    expect(cost(launches.live, data.snapshotAt)).toBeCloseTo(
        ((Date.parse(data.snapshotAt) - Date.parse(launches.live.launchedAt)) / 1000) * 0.00006112,
        10
    );
    expect(totalCost([launches.failed, launches.unclaimed], data.snapshotAt)).toBeCloseTo(390 * 0.00006112, 10);
    expect(cost({ ...launches['runner-1'], profile: 'lite' }, data.snapshotAt)).toBeCloseTo(600 * 0.000002015, 10);
    await stub.idle();
});

test("a completed webhook with unfinished steps is judged by GitHub's conclusion, and verifies onboarding only when it succeeded", async () => {
    type Seeded = Awaited<ReturnType<typeof installation>>;
    const abandon = async ({ job, launch }: Seeded, id: number, conclusion: string) => {
        await job(id, { runner: id, queued: at(1), completed: at(1, 700), conclusion });
        await launch(`runner-${id}`, { runner: id, launched: at(1), claimed: true, stopped: at(1, 600), reason: 'abandoned' });
    };
    const mixed = await installation('abandoned');
    await abandon(mixed, 1, 'success');
    await abandon(mixed, 2, 'failure');
    await abandon(mixed, 3, 'cancelled');
    const data = await mixed.snapshot(7);
    const launches = Object.fromEntries(data.launches.map((entry) => [entry.id, entry]));
    const outcome = (id: number) =>
        result(
            data.jobs.find((row) => row.id === id)!,
            launches[`runner-${id}`]
        );
    expect([launches['runner-1'].stopReason, outcome(1)]).toEqual(['completed', 'Succeeded']);
    expect([launches['runner-2'].stopReason, outcome(2)]).toEqual(['lost', 'Runner problem']);
    expect([launches['runner-3'].stopReason, outcome(3)]).toEqual(['completed', 'Canceled']);

    const passed = await installation('abandoned-success');
    await abandon(passed, 1, 'success');
    expect((await passed.snapshot(7)).onboarding.firstJob).toBe('succeeded');

    const failed = await installation('abandoned-failure');
    await abandon(failed, 1, 'failure');
    expect((await failed.snapshot(7)).onboarding.firstJob).toBe('none');

    await Promise.all([mixed, passed, failed].map(({ stub }) => stub.idle()));
});

test('the oldest queued jobs of a label read as starting, one per unassigned live runner', async () => {
    const { query, job, launch, snapshot } = await installation('queued');
    for (const id of [4, 1, 2, 3]) await job(id, { run: 1, queued: at(1, id) });
    await job(5, { run: 2, queued: at(1) });
    await launch('booting', { launched: Date.now() });
    await launch('registered', { runner: 20, launched: Date.now() });
    await launch('claimed', { runner: 21, launched: Date.now(), claimed: true });
    await launch('stopped', { launched: Date.now(), stopped: Date.now() });
    await query('UPDATE launches SET label = ?', runnerLabel(1, 'standard-3'));

    const first = await snapshot(7);
    expect(idleRunners(first, boardRuns(first, first.snapshotAt).flat())).toBe(0);
    expect(queued(first)).toEqual([
        [5, 'waiting'],
        [1, 'starting'],
        [2, 'starting'],
        [3, 'waiting'],
        [4, 'waiting'],
    ]);
    await query('UPDATE jobs SET runner_id = 21 WHERE job_id = 1');
    expect(queued(await snapshot(7))).toEqual([
        [5, 'waiting'],
        [2, 'starting'],
        [3, 'starting'],
        [4, 'waiting'],
    ]);
});

test('only a job that succeeded, stopped and was deregistered verifies an installed app', async () => {
    const { stub, query, job, launch, snapshot } = await installation('verified');
    const seed = async (id: number, reason: string) => {
        await job(id, { runner: id, queued: at(1), completed: at(1, 700) });
        await launch(`runner-${id}`, { runner: id, launched: at(1), claimed: true, stopped: at(1, 600), reason });
    };
    await seed(1, 'lost');
    await seed(2, 'lifetime_limit');
    await seed(3, 'completed');
    expect((await snapshot(7)).health.status).toBe('needs_setup');
    await stub.install([repository.full_name]);
    await query('UPDATE launches SET cleanup = NULL');
    expect((await snapshot(7)).health.status).toBe('connected');
    await query("UPDATE launches SET cleanup = 'absent' WHERE name = 'runner-3'");
    expect(await snapshot(7)).toMatchObject({
        health: { status: 'verified' },
        onboarding: { githubApp: 'registered', repositories: 1, firstJob: 'succeeded' },
        installation: {
            organization: 'DefectiveCode',
            appSlug: 'runner-test',
            repositories: [repository.full_name],
            lastJobs: { [repository.full_name]: iso(at(1)) },
        },
    });
});

test('the board keeps live and just-finished jobs, grouped by run with running runs first', async () => {
    const { query, job, run, launch, snapshot } = await installation('board');
    const now = Date.now();
    const yesterday = at(0, -1);
    await job(1, { run: 1, runner: 1, queued: now - 60_000 });
    await launch('runner-1', { runner: 1, launched: now - 55_000, claimed: true });
    await job(2, { run: 1, queued: now - 59_000 });
    await job(3, { run: 2, queued: now - 20_000 });
    await job(4, { run: 3, runner: 4, queued: yesterday, completed: now - 5_000, conclusion: 'failure' });
    await launch('runner-4', { runner: 4, launched: yesterday, claimed: true, stopped: now - 2_000, reason: 'completed' });
    await job(5, { run: 3, queued: yesterday, completed: now - 5_000, conclusion: 'cancelled' });
    await job(6, { run: 4, queued: yesterday, completed: now - 40_000, conclusion: 'cancelled' });
    await job(7, { run: 5, runner: 7, queued: now - 120_000 });
    await launch('runner-7', { runner: 7, launched: now - 110_000, claimed: true, stopped: now - 90_000, reason: 'lost' });
    await job(8, { run: 6, queued: now - 10_000 });
    await run(1, 'feat/board', { pr: 142 });
    await launch('booting', { launched: now });
    await launch('draining', { runner: 9, launched: now });
    await launch('spare', { runner: 10, launched: now });
    await query("UPDATE launches SET stop_requested_at = ? WHERE name IN ('runner-1', 'draining')", now);

    const data = await snapshot(1);
    expect(idleRunners(data, boardRuns(data, data.snapshotAt).flat())).toBe(3);
    const board = (time: string) => boardRuns(data, time).map((rows) => rows.map(({ job: row, state }) => `${row.id} ${state}`).join(', '));
    const active = ['1 running, 2 waiting', '8 waiting', '3 waiting'];
    expect(board(data.snapshotAt)).toEqual([...active, '4 finished, 5 finished']);
    expect(board(iso(Date.parse(data.snapshotAt) + finishedLingerMs))).toEqual(active);
    expect(data.jobs.map(({ id }) => id)).not.toContain(6);
    expect(data.launches.find(({ id }) => id === 'runner-4')).toMatchObject({ jobId: 4 });
    expect(
        result(
            data.jobs.find(({ id }) => id === 2)!,
            undefined
        )
    ).toBe('Queued');
});

test('history groups by pull request or branch, judging only the latest commit and its latest attempts', async () => {
    const { stub, job, run, launch, snapshot } = await installation('changes');
    const old = 'a'.repeat(40);
    const next = 'b'.repeat(40);
    const finish = async (id: number, runId: number, queued: number, conclusion = 'success', attempt = 1) => {
        await job(id, { run: runId, attempt, runner: id, queued, completed: queued + 60_000, conclusion });
        await launch(`runner-${id}`, { runner: id, launched: queued, claimed: true, stopped: queued + 70_000, reason: 'completed' });
    };
    await run(1, 'feat/one', { sha: old, pr: 17, title: 'Add rate limiter' });
    await run(2, 'feat/one', { sha: next, pr: 17, title: 'Add rate limiter' });
    await run(3, 'feat/one', { sha: next, pr: 17, title: 'Add rate limiter' });
    await run(4, 'main', { sha: next });
    await run(5, 'chore/rerun', { sha: next, pr: 18 });
    await run(5, 'chore/rerun', { sha: next, pr: 18, attempt: 2 });
    await finish(1, 1, at(1, 100), 'failure');
    await finish(2, 2, at(1, 200));
    await finish(3, 3, at(1, 300), 'cancelled');
    await job(4, { run: 4, runner: 4, queued: at(1, 400) });
    await finish(5, 5, at(1, 10), 'failure');
    await finish(6, 5, at(1, 500), 'success', 2);

    const changes = async () => (await snapshot(7)).changes;
    const grouped = await changes();
    expect(grouped.map(({ pullRequest, branch, outcome, workflows, runId }) => [pullRequest?.number ?? branch, outcome, workflows, runId])).toEqual([
        [18, 'Succeeded', 1, 5],
        ['main', 'Running', 1, 4],
        [17, 'Succeeded', 2, 3],
    ]);
    expect(grouped[2]).toMatchObject({ sha: next, seconds: 60, pullRequest: { title: 'Add rate limiter' } });

    await finish(7, 2, at(1, 250), 'failure');
    expect((await changes()).find(({ pullRequest }) => pullRequest?.number === 17)).toMatchObject({ outcome: 'Failed', runId: 2 });
    expect(await stub.workflows(repository.id, 3)).toEqual([
        { runId: 2, name: workflowJob.workflow_name, state: 'failed' },
        { runId: 3, name: workflowJob.workflow_name, state: 'succeeded' },
        { runId: 4, name: workflowJob.workflow_name, state: 'running' },
        { runId: 5, name: workflowJob.workflow_name, state: 'succeeded' },
    ]);
});

test('workflow tabs read running or starting from their jobs, and a starting job reaches the run graph', async () => {
    const { stub, query, job, run, launch } = await installation('tabs');
    await stub.install([repository.full_name]);
    for (const id of [1, 2, 3]) await run(id, 'feat/tabs', { sha: 'c'.repeat(40) });
    await job(1, { run: 1, runner: 1, queued: Date.now() - 60_000 });
    await job(11, { run: 1, queued: Date.now() - 60_000 });
    await job(2, { run: 2, queued: Date.now() - 50_000 });
    await job(3, { run: 3, queued: Date.now() - 40_000 });
    await launch('booting', { launched: Date.now() });
    await query('UPDATE launches SET label = ?', runnerLabel(2, 'standard-3'));
    expect((await stub.workflows(repository.id, 1)).map(({ runId, state }) => [runId, state])).toEqual([
        [1, 'running'],
        [2, 'starting'],
        [3, 'queued'],
    ]);
    expect((await stub.runSource(repository.id, 2))!.starting).toEqual([2]);
});

test('the coordinator serves one page of the board at a time', async () => {
    const { stub, job } = await installation('board-pages');
    for (let id = 1; id <= 14; id++) await job(id, { queued: Date.now() - id * 1000 });
    const second = (await stub.board({ show: 'all', group: 'job', page: 2 })) as unknown as Board;
    expect([second.total, second.pages, second.page, second.cards.length, second.pending]).toEqual([14, 2, 2, 2, 14]);
});

test('a partial re-run keeps the jobs it did not repeat in history, pull request outcomes and workflow tabs', async () => {
    const { stub, job, run, launch, snapshot } = await installation('partial');
    const finish = async (id: number, name: string, conclusion: string, attempt = 1) => {
        const queued = at(1, id * 100);
        await job(id, { run: 1, attempt, name, runner: id, queued, completed: queued + 90_000, conclusion });
        await launch(`runner-${id}`, { runner: id, launched: queued, claimed: true, stopped: queued + 95_000, reason: 'completed' });
    };
    await run(1, 'feat/partial', { pr: 5 });
    await run(1, 'feat/partial', { pr: 5, attempt: 2 });
    await finish(1, 'Lint', 'success');
    await finish(2, 'E2E', 'failure');
    await finish(3, 'Unit', 'failure');
    await finish(4, 'Unit', 'success', 2);

    const change = async () => (await snapshot(7)).changes[0];
    expect(await change()).toMatchObject({ outcome: 'Failed', seconds: 180, workflows: 1 });
    expect(await stub.workflows(repository.id, 1)).toMatchObject([{ runId: 1, state: 'failed' }]);

    await job(5, { run: 1, attempt: 2, name: 'E2E', queued: at(1, 500), completed: at(1, 500), conclusion: 'skipped' });
    expect(await change()).toMatchObject({ outcome: 'Succeeded', seconds: 120 });
    expect(await stub.workflows(repository.id, 1)).toMatchObject([{ runId: 1, state: 'succeeded' }]);
});

test('runRecords returns only that run’s jobs and claimed launches, even after thirty days', async () => {
    const { stub, job, run, launch, snapshot } = await installation('run-records');
    const sixtyDaysAgo = Date.now() - 60 * 86_400_000;
    await run(91, 'main');
    await run(92, 'main');
    await job(1, { run: 91, runner: 10, queued: sixtyDaysAgo, completed: sixtyDaysAgo + 30_000, conclusion: 'success' });
    await launch('old-runner', { runner: 10, launched: sixtyDaysAgo, claimed: true, stopped: sixtyDaysAgo + 35_000, reason: 'completed' });
    await job(2, { run: 92, runner: 11, queued: Date.now() - 10_000, completed: Date.now() - 5_000, conclusion: 'success' });
    await launch('new-runner', { runner: 11, launched: Date.now() - 10_000, claimed: true, stopped: Date.now() - 4_000, reason: 'completed' });

    expect((await snapshot(30)).jobs.map(({ id }) => id)).toEqual([2]);
    const records = await stub.runRecords(repository.id, 91);
    expect(records.jobs.map(({ id }) => id)).toEqual([1]);
    expect(records.launches.map(({ id }) => id)).toEqual(['old-runner']);
});

test('daily pruning removes expired sessions and old report sends while keeping active sessions and upgrade notices', async () => {
    const { stub, query } = await installation('prune-expired');
    const now = Date.now();
    const hundredDaysAgo = now - 100 * 86_400_000;
    await query("INSERT INTO user (id, name, email, role) VALUES ('u1', 'Ada', 'ada@github.invalid', 'admin')");
    await query(
        "INSERT INTO session (id, token, user_id, expires_at) VALUES ('expired', 't1', 'u1', ?), ('live', 't2', 'u1', ?)",
        now - 1,
        now + 60_000
    );
    await query(
        "INSERT INTO email_sends (type, period, user_id, status, claimed_at) VALUES ('weekly', '2026-01-05', 'u1', 'sent', ?), ('upgrade', '1.1.0', 'u1', 'sent', ?)",
        hundredDaysAgo,
        hundredDaysAgo
    );

    await stub.makeTickDue();
    await stub.tick();

    expect(await query('SELECT id FROM session ORDER BY id')).toEqual([{ id: 'live' }]);
    expect(await query('SELECT type, period FROM email_sends ORDER BY type')).toEqual([{ type: 'upgrade', period: '1.1.0' }]);
});
