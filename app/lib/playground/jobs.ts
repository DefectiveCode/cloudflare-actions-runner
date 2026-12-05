import type { BoardRow, Launch, PullRequest, Records } from '../activity';
import type { Profile, StopReason } from '../cloudflare';
import type { Estimate } from '../estimate';
import type { Job } from '../proof';
import { iso, longBranch, longJobName, longRepository, sha } from './names';

let sequence = 100;

export function job(changes: Partial<Job> = {}): Job {
    const id = changes.id ?? ++sequence;
    return {
        id,
        repoId: 1,
        runId: id,
        attempt: 1,
        name: 'test',
        repository: 'acme/widgets',
        branch: 'feat/checkout',
        htmlUrl: 'https://github.com/acme/widgets/actions',
        status: 'completed',
        conclusion: 'success',
        createdAt: iso(600),
        startedAt: iso(580),
        completedAt: iso(400),
        runnerName: `cf-runner-${id}`,
        runnerId: id,
        profile: 'standard-2',
        label: `cloudflare=${id}/runner=standard-2`,
        headSha: sha,
        workflowName: 'CI',
        workflowPath: '.github/workflows/ci.yml',
        event: 'pull_request',
        actor: 'octocat',
        displayTitle: 'Add one-click checkout',
        runnerGroup: 'default',
        steps: [
            { name: 'Set up job', status: 'completed', conclusion: 'success', startedAt: iso(580), completedAt: iso(570) },
            { name: 'Run actions/checkout@v7', status: 'completed', conclusion: 'success', startedAt: iso(570), completedAt: iso(560) },
            { name: 'Run tests', status: 'completed', conclusion: changes.conclusion ?? 'success', startedAt: iso(560), completedAt: iso(400) },
        ],
        ...changes,
    };
}

export function launch(of: Job, changes: Partial<Launch> = {}): Launch {
    return {
        id: `launch-${of.id}`,
        jobId: of.id,
        repository: of.repository,
        runnerName: of.runnerName ?? `cf-runner-${of.id}`,
        profile: of.profile,
        launchedAt: of.createdAt,
        claimedAt: of.startedAt,
        stoppedAt: of.completedAt,
        stopReason: of.completedAt ? 'completed' : null,
        ...changes,
    };
}

const queued = (changes: Partial<Job>): Job =>
    job({ status: 'queued', conclusion: null, startedAt: null, completedAt: null, runnerId: null, runnerName: null, steps: [], ...changes });

export function queuedRow(state: Exclude<BoardRow['state'], 'running' | 'finished'>, changes: Partial<Job> = {}): BoardRow {
    return { job: queued({ name: state, createdAt: iso(95), ...changes }), launch: undefined, state };
}

export function runningRow(elapsed: number, estimate: Estimate | undefined, changes: Partial<Job> = {}): BoardRow {
    const own = job({
        status: 'in_progress',
        conclusion: null,
        createdAt: iso(elapsed + 20),
        startedAt: iso(elapsed),
        completedAt: null,
        ...changes,
    });
    return { job: own, launch: launch(own, { launchedAt: iso(elapsed + 18) }), state: 'running', estimate };
}

const later = -86_400;

export function finishedRow(conclusion: string, stopReason: StopReason, changes: Partial<Job> = {}): BoardRow {
    const own = job({ conclusion, createdAt: iso(later + 200), startedAt: iso(later + 180), completedAt: iso(later), ...changes });
    return { job: own, launch: launch(own, { stopReason }), state: 'finished' };
}

export const pullRequest: PullRequest = { number: 482, title: 'Add one-click checkout' };

export const usual = (expectedSeconds: number | null, samples = 20): Estimate => ({ expectedSeconds, samples });

export const longJob = (changes: Partial<Job> = {}): Partial<Job> => ({
    name: longJobName,
    repository: longRepository,
    branch: longBranch,
    workflowName: 'Continuous integration, release packaging and post-deploy smoke tests',
    workflowPath: '.github/workflows/continuous-integration-release-packaging-and-post-deploy-smoke-tests.yml',
    displayTitle: longJobName,
    ...changes,
});

const reasons: readonly [Exclude<StopReason, 'completed'>, string, Profile][] = [
    ['failed_to_start', 'with-output', 'standard-2'],
    ['unclaimed_timeout', 'no-output', 'basic'],
    ['lifetime_limit', 'updating', 'standard-4'],
    ['lost', 'loading', 'cpu=4/ram=12/disk=20'],
    ['mismatched', 'unavailable', 'standard-1'],
];

export function problemRecords(long = false): Records {
    const jobs = reasons.map(([reason, name], index) =>
        job({
            conclusion: 'failure',
            name: long ? longJob().name! : `deploy (${reason})`,
            repository: long ? longRepository : 'acme/widgets',
            runnerName: long ? `cf-runner-${name}-${'x'.repeat(60)}` : `cf-runner-${name}`,
            createdAt: iso((index + 1) * 5400),
            startedAt: iso((index + 1) * 5400 - 20),
            completedAt: iso((index + 1) * 5400 - 620),
        })
    );
    const launches = reasons.map(([stopReason, , profile], index) =>
        launch(jobs[index], {
            stopReason,
            profile,
            claimedAt: stopReason === 'unclaimed_timeout' || stopReason === 'failed_to_start' ? null : jobs[index].startedAt,
        })
    );
    return { jobs, launches };
}

export function typicalRecords(count: number, seconds = 240): Records {
    const outcomes = ['success', 'success', 'success', 'failure', 'cancelled'];
    const jobs = Array.from({ length: count }, (_, index) =>
        job({
            conclusion: outcomes[index % outcomes.length],
            createdAt: iso(index * 700 + seconds + 30),
            startedAt: iso(index * 700 + seconds),
            completedAt: iso(index * 700),
        })
    );
    return { jobs, launches: jobs.map((own) => launch(own)) };
}
