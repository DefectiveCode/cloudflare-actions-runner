import type { Snapshot } from '../activity';
import type { Artifact, GraphJob, GraphNode, RunGraph } from '../graph';
import { everyState, initialRun, mockNodes, setStates, timeline } from '../graph-playground';
import { releaseLimits } from '../limits';
import { health, installation, series, timeZone } from './activity';
import { job, launch, longJob, pullRequest, usual } from './jobs';
import { day, iso, longBranch, longRepository, longTitle, sha, unbroken } from './names';

const midway = timeline.slice(0, 8).reduce((run, step) => setStates(run, step), initialRun());

export const graphs: readonly (readonly [string, readonly GraphNode[]])[] = [
    ['Nothing started', mockNodes(initialRun())],
    ['Midway', mockNodes(midway)],
    ['Every state at once', mockNodes(setStates(initialRun(), everyState))],
    ['Finished with a failure left behind', mockNodes(timeline.reduce((run, step) => setStates(run, step), initialRun()))],
];

const step = (number: number, name: string, status: string, conclusion: string | null) => ({
    number,
    name,
    status,
    conclusion,
    startedAt: status === 'queued' ? null : iso(200 - number * 20),
    completedAt: status === 'completed' ? iso(180 - number * 20) : null,
});

export function graphJob(id: number, changes: Partial<GraphJob> = {}): GraphJob {
    return {
        id,
        name: 'test',
        status: 'completed',
        conclusion: 'success',
        startedAt: iso(300),
        completedAt: iso(120),
        htmlUrl: 'https://github.com/acme/widgets',
        runnerName: `cf-runner-${id}`,
        steps: [step(1, 'Set up job', 'completed', 'success'), step(2, 'Run tests', 'completed', changes.conclusion ?? 'success')],
        ...changes,
    };
}

const runningJob = graphJob(41, {
    name: 'running',
    status: 'in_progress',
    conclusion: null,
    startedAt: iso(500),
    completedAt: null,
    estimate: usual(900),
    steps: [step(1, 'Set up job', 'completed', 'success'), step(2, 'Run tests', 'in_progress', null), step(3, 'Upload report', 'queued', null)],
});

export const panelJobs = {
    running: runningJob,
    learning: { ...runningJob, id: 46, name: 'running, still learning', estimate: usual(null, 1) },
    failed: graphJob(42, { name: 'failed, with its log', conclusion: 'failure' }),
    unavailable: graphJob(43, { name: 'finished, log unavailable' }),
    collapsed: graphJob(48, { name: 'succeeded, log collapsed' }),
    skipped: graphJob(44, { name: 'skipped', conclusion: 'skipped', steps: [], startedAt: null, runnerName: null }),
    queued: graphJob(45, { name: 'queued', status: 'queued', conclusion: null, startedAt: null, completedAt: null, steps: [], runnerName: null }),
    long: graphJob(47, {
        name: unbroken,
        runnerName: unbroken,
        steps: [step(1, longTitle, 'completed', 'success'), step(2, unbroken, 'completed', 'success')],
    }),
};

export const jobNode = (own: GraphJob): GraphNode => ({
    id: `node-${own.id}`,
    name: own.name,
    kind: 'job',
    needs: [],
    status: own.status,
    conclusion: own.conclusion,
    startedAt: own.startedAt,
    completedAt: own.completedAt,
    jobs: [own],
});

export const matrixJobs = Array.from({ length: 18 }, (_, index) =>
    graphJob(100 + index, { name: `test (shard ${index + 1})`, conclusion: index === 4 ? 'failure' : 'success' })
);

export const matrixNode: GraphNode = { ...jobNode(matrixJobs[0]), id: 'matrix', name: 'test', kind: 'matrix', jobs: matrixJobs };

export const jobLog = [
    '2026-12-04T10:00:00Z ##[group]Run bun test',
    '2026-12-04T10:00:01Z ##[command]bun test',
    '2026-12-04T10:00:02Z \u001b[32m✓\u001b[0m adds to the cart',
    '2026-12-04T10:00:03Z ##[warning]A snapshot is obsolete',
    `2026-12-04T10:00:04Z ${unbroken.repeat(3)}`,
    '2026-12-04T10:00:05Z ##[error]Process completed with exit code 1.',
    '2026-12-04T10:00:06Z ##[endgroup]',
].join('\n');

export const artifacts: readonly Artifact[] = [
    { id: 1, name: 'coverage', bytes: 0, expired: false, expiresAt: iso(-7 * day) },
    { id: 2, name: `${unbroken}.tar.gz`, bytes: 9_876_543_210_000, expired: false, expiresAt: null },
    { id: 3, name: 'old-build', bytes: 1200, expired: true, expiresAt: iso(day) },
];

export function runGraph(changes: Partial<RunGraph['run']> = {}, rest: Partial<RunGraph> = {}): RunGraph {
    const id = changes.id ?? 900;
    return {
        repository: 'acme/widgets',
        run: {
            id,
            attempt: 1,
            workflow: 'CI',
            title: 'Add one-click checkout',
            status: 'completed',
            conclusion: 'success',
            branch: 'feat/checkout',
            sha,
            htmlUrl: 'https://github.com/acme/widgets/actions/runs/900',
            ...changes,
        },
        pullRequest,
        nodes: [],
        unplaced: [],
        reason: null,
        ...rest,
    };
}

export const runHeaders: readonly (readonly [string, RunGraph])[] = [
    ['Succeeded', runGraph({ id: 901 })],
    ['Failed, third attempt', runGraph({ id: 902, conclusion: 'failure', attempt: 3 })],
    ['Running', runGraph({ id: 903, status: 'in_progress', conclusion: null }, { unplaced: [runningJob] })],
    ['Queued, no pull request, artifacts loading', runGraph({ id: 904, status: 'queued', conclusion: null }, { pullRequest: undefined })],
    [
        'Very long title, repository and branch',
        runGraph(
            { id: 905, title: longTitle, workflow: longTitle, branch: longBranch, conclusion: 'cancelled' },
            { repository: longRepository, pullRequest: { number: 1234567, title: `${longTitle} ${unbroken}` } }
        ),
    ],
];

export const recordJob = job(longJob({ id: 61, conclusion: 'failure' }));

const claimed = job({ id: panelJobs.failed.id, name: panelJobs.failed.name, conclusion: 'failure' });

export function snapshot(changes: Partial<Snapshot> = {}): Snapshot {
    return {
        snapshotAt: iso(),
        timeZone,
        series: { 7: series.week },
        installation: installation(),
        health: health.verified,
        limits: releaseLimits,
        onboarding: { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' },
        liveRunners: [],
        launches: [launch(claimed), launch(recordJob, { stopReason: 'lost' })],
        stalled: [],
        jobs: [claimed, recordJob],
        runs: {},
        changes: [],
        estimates: {},
        blocked: [],
        spending: null,
        ...changes,
    };
}
