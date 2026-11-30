import { claimedProblemReasons, retryableReasons, runnerLabel, runnerProfile, type StopReason } from './cloudflare';
import { releaseLimits } from './limits';
import { runKey, type Launch, type ProblemReason, type Run, type Snapshot } from './activity';
import type { Onboarding } from './onboarding';
import type { Job } from './proof';

const snapshotAt = '2026-11-30T12:25:04.000Z';
const organization = 'acme-labs';
const limits = releaseLimits;

const workloads = [
    { repo: 'api', name: 'Test suite', workflow: 'CI', file: 'ci.yml', command: 'bun test', seconds: 340 },
    { repo: 'api', name: 'Lint and types', workflow: 'CI', file: 'ci.yml', command: 'bun run lint', seconds: 95 },
    { repo: 'web', name: 'Build', workflow: 'CI', file: 'ci.yml', command: 'bun run build', seconds: 210 },
    { repo: 'web', name: 'End-to-end tests', workflow: 'Browser tests', file: 'e2e.yml', command: 'bun run e2e', seconds: 620 },
    { repo: 'infra', name: 'Plan', workflow: 'Terraform', file: 'terraform.yml', command: 'terraform plan', seconds: 130 },
];

const actors = ['mara-chen', 'devon-oyelaran', 'priya-natarajan', 'sam-ito'];
const pullRequests = [
    { repo: 'api', number: 131, branch: 'fix/session-expiry', title: 'Fix session expiry on idle tabs', opened: 29, closed: 20 },
    { repo: 'api', number: 136, branch: 'feat/audit-log', title: 'Record audit events for role changes', opened: 21, closed: 8 },
    { repo: 'api', number: 142, branch: 'feat/rate-limit', title: 'Add rate limiter', opened: 6, closed: 0 },
    { repo: 'api', number: 144, branch: 'fix/webhook-retries', title: 'Retry failed webhook deliveries', opened: 3, closed: 0 },
    { repo: 'web', number: 318, branch: 'feat/billing-export', title: 'Add CSV export for invoices', opened: 29, closed: 14 },
    { repo: 'web', number: 324, branch: 'chore/dependency-bumps', title: 'Bump dependencies', opened: 15, closed: 7 },
    { repo: 'web', number: 331, branch: 'feat/settings-redesign', title: 'Redesign account settings', opened: 8, closed: 0 },
    { repo: 'infra', number: 57, branch: 'chore/provider-upgrade', title: 'Upgrade the Cloudflare Terraform provider', opened: 29, closed: 12 },
    { repo: 'infra', number: 61, branch: 'feat/preview-environments', title: 'Add preview environments', opened: 11, closed: 0 },
];
const commits = [
    'Tighten request validation',
    'Cache repository lookups',
    'Document the release process',
    'Handle empty webhook payloads',
    'Remove unused feature flag',
];

const problems: Record<string, ProblemReason> = {
    '0:1': 'failed_to_start',
    '0:3': 'unclaimed_timeout',
    '0:5': 'lifetime_limit',
    '1:2': 'lost',
    '2:4': 'failed_to_start',
    '4:2': 'lifetime_limit',
    '5:2': 'unclaimed_timeout',
    '9:2': 'failed_to_start',
    '12:1': 'unclaimed_timeout',
    '17:2': 'lifetime_limit',
    '19:1': 'failed_to_start',
    '24:2': 'failed_to_start',
    '27:1': 'unclaimed_timeout',
};

const at = (time: number) => new Date(time).toISOString();
const today = Date.parse(`${snapshotAt.slice(0, 10)}T00:00:00Z`);
const todayAt = (clockTime: string) => Date.parse(`${snapshotAt.slice(0, 10)}T${clockTime}Z`);

export const mockTestRun = { runnerName: 'cf-18000000000-a3f1', elapsedSeconds: 24 };

export function mockSnapshot(onboarding: Onboarding): Snapshot {
    let seed = 41;
    const next = (bound: number) => {
        seed = (seed * 48271) % 2147483647;
        return seed % bound;
    };
    const jobs: Job[] = [];
    const launches: Launch[] = [];
    const runs: Record<string, Run> = {};

    function queue(createdAt: number, workload: (typeof workloads)[number]): Job {
        const sequence = jobs.length + 1;
        const repository = `${organization}/${workload.repo}`;
        const id = 52_000_000_000 + sequence * 7919;
        const runId = 18_000_000_000 + sequence * 6151;
        const daysAgo = Math.ceil((today - createdAt) / 86_400_000);
        const open = pullRequests.filter((item) => item.repo === workload.repo && item.opened >= daysAgo && item.closed <= daysAgo);
        const pull = [undefined, ...open][next(open.length + 1)];
        const branch = pull?.branch ?? 'main';
        runs[runKey({ repository, runId, attempt: 1 })] = { pullRequest: pull && { number: pull.number, title: pull.title } };
        const record: Job = {
            id,
            runId,
            attempt: 1,
            name: workload.name,
            repository,
            branch,
            htmlUrl: `https://github.com/${repository}/actions/runs/${runId}/job/${id}`,
            status: 'queued',
            conclusion: null,
            createdAt: at(createdAt),
            startedAt: null,
            completedAt: null,
            runnerName: null,
            runnerId: null,
            profile: runnerProfile,
            label: runnerLabel(runId),
            headSha: Array.from({ length: 5 }, () => next(2147483647).toString(16).padStart(8, '0')).join(''),
            workflowName: workload.workflow,
            workflowPath: `.github/workflows/${workload.file}`,
            event: pull ? 'pull_request' : 'push',
            actor: actors[next(actors.length)],
            displayTitle: commits[next(commits.length)],
            runnerGroup: null,
            steps: [],
        };
        jobs.push(pull ? { ...record, displayTitle: pull.title } : record);
        return jobs[sequence - 1];
    }

    function steps(command: string, start: number, end: number, conclusion: string | null): Job['steps'] {
        const names = ['Set up job', 'Run actions/checkout@v5', `Run ${command}`, 'Complete job'];
        const edges = [start, start + 3000, start + 9000, end - 2000, end];
        return names.map((name, index) => {
            const unfinished = conclusion === null && index >= 2;
            return {
                name,
                status: unfinished ? (index === 2 ? 'in_progress' : 'queued') : 'completed',
                conclusion: unfinished ? null : index === 2 ? conclusion : 'success',
                startedAt: unfinished && index > 2 ? null : at(edges[index]),
                completedAt: unfinished ? null : at(edges[index + 1]),
            };
        });
    }

    function launch(job: Job, launchedAt: number, state: Partial<Launch> = {}): Launch {
        const entry: Launch = {
            id: `launch-${launches.length + 1}`,
            jobId: job.id,
            repository: job.repository,
            runnerName: `cf-${job.runId}-${next(65536).toString(16).padStart(4, '0')}`,
            profile: runnerProfile,
            launchedAt: at(launchedAt),
            claimedAt: null,
            stoppedAt: null,
            stopReason: null,
            ...state,
        };
        launches.push(entry);
        return entry;
    }

    function claim(
        job: Job,
        workload: (typeof workloads)[number],
        launchedAt: number,
        claimedAt: number,
        end: { completedAt: number; conclusion: string; reason: StopReason } | null
    ): Launch {
        const entry = launch(job, launchedAt, {
            claimedAt: at(claimedAt),
            stoppedAt:
                end &&
                at(end.completedAt + { completed: 4000, lifetime_limit: 0, lost: -4000, failed_to_start: 0, unclaimed_timeout: 0 }[end.reason]),
            stopReason: end && end.reason,
        });
        jobs[jobs.indexOf(job)] = {
            ...job,
            status: end ? 'completed' : 'in_progress',
            conclusion: end && end.conclusion,
            startedAt: at(claimedAt),
            completedAt: end && at(end.completedAt),
            runnerName: entry.runnerName,
            runnerId: 100 + launches.length,
            runnerGroup: 'Default',
            steps: steps(workload.command, claimedAt, end ? end.completedAt : Date.parse(snapshotAt), end && end.conclusion),
        };
        return entry;
    }

    const slots = Array.from({ length: limits.concurrent }, () => 0);

    for (let daysAgo = 29; daysAgo >= 0; daysAgo -= 1) {
        const day = today - daysAgo * 86_400_000;
        const weekend = [0, 6].includes(new Date(day).getUTCDay());
        const count = daysAgo === 0 ? 9 : weekend ? 3 + next(3) : 11 + next(5);
        const [first, span] = daysAgo === 0 ? [40, 560] : [420, 840];
        const arrivals = Array.from({ length: count }, () => (first + next(span)) * 60_000 + next(60) * 1000).sort((a, b) => a - b);
        arrivals.forEach((offset, index) => {
            const createdAt = day + offset;
            const workload = workloads[next(workloads.length)];
            const reason = problems[`${daysAgo}:${index}`];
            const slot = slots.indexOf(Math.min(...slots));
            const job = queue(createdAt, workload);
            let launchedAt = Math.max(createdAt + 3000, slots[slot] + 4000);
            const retried = retryableReasons.find((item) => item === reason);
            const broken = claimedProblemReasons.find((item) => item === reason);
            if (retried) {
                const stoppedAt = launchedAt + (retried === 'failed_to_start' ? 90_000 : limits.unclaimed * 60_000);
                launch(job, launchedAt, { stoppedAt: at(stoppedAt), stopReason: retried });
                launchedAt = stoppedAt + 5000;
            }
            const claimedAt = launchedAt + (28 + next(45)) * 1000;
            const roll = next(100);
            const conclusion = broken || roll < 11 ? 'failure' : roll < 15 ? 'cancelled' : 'success';
            const length = Math.round(workload.seconds * (0.7 + next(70) / 100) * (conclusion === 'success' ? 1 : 0.6));
            const completedAt = reason === 'lifetime_limit' ? launchedAt + limits.lifetime * 60_000 : claimedAt + length * 1000;
            const entry = claim(job, workload, launchedAt, claimedAt, {
                completedAt,
                conclusion,
                reason: broken ?? 'completed',
            });
            slots[slot] = Date.parse(entry.stoppedAt!);
        });
    }

    const [suite, , build, browser, plan] = workloads;
    const finished = (clockTime: string) => ({ completedAt: todayAt(clockTime), conclusion: 'success', reason: 'completed' as const });
    const long = claim(queue(todayAt('11:37:58'), browser), browser, todayAt('11:38:04'), todayAt('11:39:00'), null);
    claim(queue(todayAt('12:07:50'), browser), browser, todayAt('12:08:00'), todayAt('12:08:42'), finished('12:21:46'));
    claim(queue(todayAt('12:11:55'), suite), suite, todayAt('12:12:00'), todayAt('12:12:51'), finished('12:22:58'));
    const recent = claim(queue(todayAt('12:13:56'), suite), suite, todayAt('12:14:00'), todayAt('12:14:48'), null);
    const waiting = launch(queue(todayAt('12:19:00'), build), todayAt('12:21:54'));
    const starting = launch(queue(todayAt('12:19:40'), plan), todayAt('12:23:06'));
    queue(todayAt('12:20:15'), workloads[1]);
    queue(todayAt('12:21:12'), build);

    return {
        snapshotAt,
        installation: {
            organization,
            repositories: [`${organization}/api`, `${organization}/web`, `${organization}/infra`],
            runnerVersion: '2.330.0',
        },
        health: { status: 'verified', lastEventAt: at(todayAt('12:23:02')) },
        limits,
        onboarding,
        liveRunners: [
            { launchId: long.id, state: 'running' },
            { launchId: recent.id, state: 'running' },
            { launchId: waiting.id, state: 'waiting' },
            { launchId: starting.id, state: 'starting' },
        ],
        launches,
        stalled: [],
        jobs,
        runs,
    };
}
