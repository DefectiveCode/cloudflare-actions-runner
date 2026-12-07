import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import type { Launch } from '../app/lib/activity';
import { checkOutput, checkRunId, checkState, type CheckRun } from '../app/lib/check';
import type { Job } from '../app/lib/proof';
import type { CheckRequest } from '../app/server/github';
import type { AdmissionCoordinator } from './fixture';
import { repository, workflowJob, workflowRun } from './payloads';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;
const origin = 'https://runners.example';
const commitUrl = `${origin}/runs/${repository.id}`;
const url = `${commitUrl}/42`;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        durableObjects: {
            CONTROLLER: { className: 'AdmissionCoordinator', useSQLite: true },
            RUNNERS: { className: 'TestContainer', useSQLite: true },
        },
    });
    await runtime.ready;
});
afterAll(() => runtime.dispose());

const running = (runnerId: unknown) => ({ status: 'in_progress', started_at: '2026-11-30T03:57:00Z', runner_id: runnerId });
const done = (runnerId: unknown) => ({ ...running(runnerId), status: 'completed', conclusion: 'success', completed_at: '2026-11-30T03:57:53Z' });

async function installation(name: string) {
    const stub = (await coordinator(runtime, name)) as unknown as AdmissionCoordinator;
    let deliveries = 0;
    const send = (id: number, changes: object = {}) =>
        stub.recordJob(`delivery-${deliveries++}`, repository, { ...workflowJob, id, name: `job ${id}`, ...changes } as never, origin);
    const finishRun = (changes: object = {}) =>
        stub.recordRun(`delivery-${deliveries++}`, repository, { ...workflowRun, status: 'completed', ...changes } as never, origin);
    const checks = async () => (await stub.checks()) as unknown as CheckRequest[];
    const sent = async () => (await checks()).map(({ checkRunId, status, conclusion }) => [checkRunId ?? 'new', status, conclusion ?? null]);
    const runners = async () =>
        (await (await storage(runtime, 'AdmissionCoordinator', name)).exec('SELECT runner_id FROM launches ORDER BY rowid')).map(
            (row) => row.runner_id
        );
    return { stub, send, finishRun, checks, sent, runners };
}

test('one check follows a run: created on admission, started on the first claim, completed when the run ends', async () => {
    const { stub, send, finishRun, checks, sent, runners } = await installation('lifecycle');
    await send(1);
    await send(2);
    expect(await sent()).toEqual([['new', 'queued', null]]);
    expect((await checks())[0]).toMatchObject({
        owner: 'DefectiveCode',
        repo: 'cloudflare-actions-runner',
        headSha: workflowJob.head_sha,
        name: 'Defective Runners',
        details_url: url,
        external_id: `${repository.id}:${workflowJob.head_sha}`,
    });
    const [one, two] = await runners();
    await send(1, running(one));
    await send(2, running(two));
    await send(1, done(one));
    await send(2, done(two));
    await stub.tick();
    expect(await sent()).toEqual([
        ['new', 'queued', null],
        [701, 'in_progress', null],
    ]);
    await finishRun();
    await stub.tick();
    expect((await sent()).slice(2)).toEqual([[701, 'completed', 'success']]);
    const { output } = (await checks())[2];
    expect(output.title).toStartWith('2 jobs on Cloudflare · 1m 46s · ');
    expect(output.summary).toContain(`| [job 1](${url}?job=1) | standard-3 | 53s | Succeeded |`);
    expect(output.summary).toEndWith('\n\n---\nRuns on Defective Runners · [defectivecode.com](https://defectivecode.com)');
    await stub.tick();
    expect(await sent()).toHaveLength(3);
});

test('changes that arrive while a call is in flight become one update', async () => {
    const { stub, send, runners, sent } = await installation('coalesce');
    await stub.holdCheck();
    await send(1);
    await send(2);
    const [one, two] = await runners();
    await send(1, running(one));
    await send(2, running(two));
    await stub.releaseCheck();
    expect(await sent()).toEqual([
        ['new', 'queued', null],
        [701, 'in_progress', null],
    ]);
});

test('a lost runner fails the check and is listed, while a failed job of your own does not', async () => {
    const { stub, send, finishRun, checks, runners } = await installation('lost');
    await send(1);
    await send(2);
    const [one, two] = await runners();
    await send(1, { ...done(one), conclusion: 'failure' });
    await send(2, { ...done(two), conclusion: 'failure', steps: [{ name: 'Run', number: 1, status: 'in_progress', conclusion: null }] });
    await finishRun();
    await stub.tick();
    const last = (await checks()).at(-1)!;
    expect([last.status, last.conclusion]).toEqual(['completed', 'failure']);
    expect(last.output.summary).toContain('| Job failed |');
    expect(last.output.summary).toContain(`**Runner problems**\n\n- Runner lost: ${workflowJob.workflow_name} / job 2`);
    console.log(`${last.output.title}\n\n${last.output.summary}`);
});

const second = { run_id: 43, labels: ['cloudflare=43/runner=standard-3'], workflow_name: 'Release' };

test('every workflow run on a commit shares one check, which completes when the last of them does', async () => {
    const { stub, send, finishRun, checks, sent, runners } = await installation('commit');
    await send(1);
    await send(2, second);
    const [one, two] = await runners();
    await send(1, done(one));
    await finishRun();
    await send(2, { ...second, ...running(two) });
    await stub.tick();
    expect((await sent()).every(([, status]) => status !== 'completed')).toBe(true);
    await send(2, { ...second, ...done(two) });
    await stub.tick();
    expect((await sent()).every(([, status]) => status !== 'completed')).toBe(true);
    await finishRun({ id: 43 });
    await stub.tick();
    expect((await sent()).filter(([id]) => id === 'new')).toHaveLength(1);
    expect((await sent()).at(-1)).toEqual([701, 'completed', 'success']);
    const last = (await checks()).at(-1)!;
    expect(last.output.title).toStartWith('2 jobs on Cloudflare · 1m 46s · ');
    expect(last.output.summary).toContain(`### ${workflowJob.workflow_name}`);
    expect(last.output.summary).toContain('### Release');
    expect(last.output.summary).toStartWith(`## Finished: 2 succeeded\n\n**[Open in Defective Runners →](${last.details_url})**`);
    expect(last.output.summary).toContain(`| [job 2](${commitUrl}/43?job=2) |`);
});

test('a re-run or a later workflow reopens the same check, even after its first publish failed', async () => {
    const { stub, send, finishRun, sent, runners } = await installation('rerun');
    await send(1);
    const [one] = await runners();
    await send(1, done(one));
    await finishRun();
    await stub.tick();
    expect((await sent()).at(-1)).toEqual([701, 'completed', 'success']);
    const before = (await sent()).length;
    await stub.answerChecks('error');
    const again = { run_attempt: 2, created_at: new Date().toISOString() };
    await send(1, again);
    await stub.skipCheckBackoff();
    await stub.tick();
    expect((await sent()).slice(before)).toEqual([
        [701, 'in_progress', null],
        [701, 'in_progress', null],
    ]);
    const rerun = (await runners()).at(-1);
    await send(1, { ...done(rerun), ...again });
    await finishRun({ run_attempt: 2 });
    await stub.tick();
    expect((await sent()).at(-1)).toEqual([701, 'completed', 'success']);
    await send(3, { ...second, created_at: new Date().toISOString() });
    expect((await sent()).at(-1)).toEqual([701, 'in_progress', null]);
});

test('a refused permission is tried once for the run and never holds up runners', async () => {
    const { stub, send, runners, sent } = await installation('refused');
    await stub.answerChecks('refused');
    await send(1);
    await send(2);
    const [one] = await runners();
    await send(1, running(one));
    await stub.tick();
    expect(await sent()).toEqual([['new', 'queued', null]]);
    expect(await runners()).toHaveLength(2);
});

test('a failed call waits out its backoff and is then retried', async () => {
    const { stub, send, runners, sent } = await installation('retry');
    await stub.answerChecks('error');
    await send(1);
    await send(2);
    expect(await sent()).toHaveLength(1);
    expect(await runners()).toHaveLength(2);
    await stub.skipCheckBackoff();
    await stub.tick();
    expect(await sent()).toEqual([
        ['new', 'queued', null],
        ['new', 'queued', null],
    ]);
});

const job = (id: number, changes: Partial<Job> = {}) =>
    ({
        id,
        name: `job ${id}`,
        profile: 'lite',
        status: 'completed',
        conclusion: 'success',
        startedAt: null,
        completedAt: null,
        workflowName: 'CI',
        workflowPath: '',
        ...changes,
    }) as Job;
const launch = (jobId: number | null, stopReason: Launch['stopReason']) =>
    ({
        id: `runner-${jobId}`,
        jobId,
        runnerName: `runner-${jobId}`,
        profile: 'lite',
        launchedAt: '2026-11-30T03:57:00Z',
        claimedAt: jobId === null ? null : '2026-11-30T03:57:00Z',
        stoppedAt: '2026-11-30T03:58:00Z',
        stopReason,
    }) as Launch;
const run = (jobs: Job[], launches: Launch[], { givenUp = [] as number[], finished = true, runId = 42, event = 'push' } = {}): CheckRun => ({
    runId,
    attempt: 1,
    event,
    jobs,
    launches,
    givenUp: new Set(givenUp),
    finished,
});
const source = (...runs: CheckRun[]) => ({ runs, now: '2026-11-30T03:59:00Z', url: commitUrl });

test('only runner problems conclude as failure', () => {
    const conclusion = (...args: Parameters<typeof run>) => checkState(source(run(...args))).conclusion;
    const unserved = job(1, { status: 'queued', conclusion: null });
    expect(conclusion([job(1, { conclusion: 'failure' })], [launch(1, 'completed')])).toBe('success');
    expect(conclusion([job(1)], [launch(null, 'failed_to_start'), launch(1, 'completed')])).toBe('success');
    expect(conclusion([job(1, { conclusion: 'failure' })], [launch(1, 'lifetime_limit')])).toBe('failure');
    expect(conclusion([job(1, { conclusion: 'failure' })], [launch(1, 'lost')])).toBe('failure');
    expect(conclusion([unserved], [launch(null, 'unclaimed_timeout')], { givenUp: [1], finished: false })).toBe('failure');
    expect(checkState(source(run([job(1)], [launch(1, 'completed')], { finished: false }))).status).toBe('in_progress');
});

test('the check opens on a failed workflow before a running one, and names events only when they differ', () => {
    const passed = run([job(1)], [launch(1, 'completed')], { runId: 1 });
    const busy = run([job(2, { status: 'in_progress', conclusion: null })], [launch(2, null)], { runId: 2, finished: false });
    const broken = run([job(3, { conclusion: 'failure' })], [launch(3, 'completed')], { runId: 3 });
    expect(checkRunId([passed, busy])).toBe(2);
    expect(checkRunId([passed, busy, broken])).toBe(3);
    const summary = (...runs: CheckRun[]) => checkOutput(source(...runs), { status: 'queued' }).summary;
    expect(summary(passed, broken)).not.toContain('(push)');
    const mixed = summary(passed, run([job(4)], [], { runId: 4, event: 'pull_request' }));
    expect(mixed).toContain('### CI (push)');
    expect(mixed).toContain('### CI (pull\\_request)');
});

test('the summary carries no explanation of how the check relates to GitHub’s own checks', () => {
    const passed = run([job(1)], [launch(1, 'completed')]);
    const lost = run([job(2, { conclusion: 'failure' })], [launch(2, 'lost')]);
    for (const [runs, state] of [
        [[passed], { status: 'completed', conclusion: 'success' }],
        [[lost], { status: 'completed', conclusion: 'failure' }],
        [[passed], { status: 'queued' }],
    ] as const) {
        const { summary } = checkOutput(source(...runs), state);
        expect(summary).not.toMatch(/own checks|did their part|follows our runners|not here/);
        expect(summary).toMatch(/^## .+\n\n\*\*\[Open in Defective Runners →\]\(.+\)\*\*\n\n### /);
    }
});

test('job names cannot break the table and a huge commit stays within GitHub’s limit', () => {
    const odd = checkOutput(source(run([job(1, { name: 'a | b [c]\nd' })], [])), { status: 'queued' });
    expect(odd.summary).toContain('[a \\| b \\[c\\] d](');
    const many = Array.from({ length: 2000 }, (_, index) => job(index, { name: `matrix ${'x'.repeat(60)} ${index}` }));
    const { summary } = checkOutput(source(run(many, [])), { status: 'queued' });
    expect(summary.length).toBeLessThanOrEqual(65_535);
    expect(summary).toMatch(/…and 1,\d{3} more jobs on \[the run page\]/);
});

async function finishedCommit(name: string) {
    const context = await installation(name);
    const { stub, send, finishRun, runners } = context;
    await send(1);
    const [one] = await runners();
    await send(1, done(one));
    await finishRun();
    await stub.tick();
    return context;
}

const ofCommit = async (checks: () => Promise<CheckRequest[]>, headSha = workflowJob.head_sha) =>
    (await checks()).filter((check) => check.headSha === headSha);

test('a later run that is still waiting for capacity reopens the completed check, and its end completes it again', async () => {
    const { stub, send, finishRun, checks } = await finishedCommit('waiting');
    const elsewhere = { run_id: 90, labels: ['cloudflare=90/runner=standard-3'], head_sha: 'b'.repeat(40) };
    await send(90, elsewhere);
    await send(91, elsewhere);
    await send(2, second);
    await stub.tick();
    const again = (await ofCommit(checks)).at(-1)!;
    expect(again).toMatchObject({ status: 'in_progress', checkRunId: 701 });
    expect(again.output.title).toStartWith('Running again · 2 jobs on Cloudflare');
    expect(again.output.summary).toStartWith('## Running again on Cloudflare');
    await send(2, { ...second, status: 'completed', conclusion: 'cancelled', completed_at: '2026-11-30T03:58:00Z' });
    await finishRun({ id: 43 });
    await stub.tick();
    const last = (await ofCommit(checks)).at(-1)!;
    expect(last).toMatchObject({ status: 'completed', conclusion: 'success' });
    expect(last.output.title).toStartWith('2 jobs on Cloudflare');
    expect((await ofCommit(checks)).filter((check) => check.checkRunId === undefined)).toHaveLength(1);
});

test('a run completion that arrives before its job, or late from an older attempt, is not lost or undone', async () => {
    const { stub, send, finishRun, sent, runners } = await installation('early');
    await finishRun({ run_attempt: 2 });
    await finishRun({ run_attempt: 1 });
    const again = { run_attempt: 2 };
    await send(1, again);
    const [one] = await runners();
    await send(1, { ...done(one), ...again });
    await stub.tick();
    expect((await sent()).at(-1)).toEqual([701, 'completed', 'success']);
});

test('the commit is the one the workflow run names, even when a job names another', async () => {
    const { stub, send, finishRun, checks, runners } = await installation('identity');
    const headSha = 'c'.repeat(40);
    await finishRun({ head_sha: headSha });
    await send(1);
    const [one] = await runners();
    await send(1, done(one));
    await stub.tick();
    expect((await checks()).at(-1)).toMatchObject({ headSha, status: 'completed' });
    expect(await ofCommit(checks)).toEqual([]);
});

test('the check still lists the jobs a partial re-run did not repeat', async () => {
    const { stub, send, finishRun, checks, runners } = await installation('partial-rerun');
    await send(1);
    await send(2);
    const [one, two] = await runners();
    await send(1, done(one));
    await send(2, { ...done(two), conclusion: 'failure' });
    await finishRun();
    await stub.tick();
    const again = { run_attempt: 2, name: 'job 2', created_at: new Date().toISOString() };
    await send(3, again);
    const rerun = (await runners()).at(-1);
    await send(3, { ...again, ...done(rerun) });
    await finishRun({ run_attempt: 2 });
    await stub.tick();
    const { output } = (await checks()).at(-1)!;
    expect(output.title).toStartWith('2 jobs on Cloudflare');
    expect(output.summary).toContain(`[job 1](${url}?job=1)`);
    expect(output.summary).toContain(`[job 2](${url}?job=3)`);
    expect(output.summary).not.toContain(`?job=2)`);
});

test('the check keeps a same-named job that a partial re-run did not repeat', async () => {
    const { stub, send, finishRun, checks, runners } = await installation('partial-twins');
    await send(1, { name: 'Test' });
    await send(2, { name: 'Test' });
    const [one, two] = await runners();
    await send(1, { ...done(one), name: 'Test' });
    await send(2, { ...done(two), name: 'Test', conclusion: 'failure' });
    await finishRun();
    await stub.tick();
    const again = { run_attempt: 2, name: 'Test', created_at: new Date().toISOString() };
    await send(3, again);
    const rerun = (await runners()).at(-1);
    await send(3, { ...again, ...done(rerun) });
    await finishRun({ run_attempt: 2 });
    await stub.tick();
    const { output } = (await checks()).at(-1)!;
    expect(output.title).toStartWith('2 jobs on Cloudflare');
    expect(output.summary).toContain(`?job=1)`);
    expect(output.summary).toContain(`?job=3)`);
    expect(output.summary).not.toContain(`?job=2)`);
});
