import { TZDate } from '@date-fns/tz';
import { addDays, addMonths, startOfDay, startOfMonth, subDays } from 'date-fns';
import { countBy, groupBy, range, sortBy } from 'es-toolkit';
import { z } from 'zod';
import type { Estimate } from './estimate';
import type { DisplayState } from './graph';
import { claimedProblemReasons, sizeOf, type Profile, type StopReason } from './cloudflare';
import { elapsedMs } from './jobs';
import type { Limits } from './limits';
import type { Onboarding } from './onboarding';
import type { ProductUpdate } from './product';
import type { Job } from './proof';
import type { ReportedDownload, RunnerSupport } from './runner-version';

export const problemReasons = {
    failed_to_start: {
        label: 'Failed to start',
        help: 'Cloudflare did not bring the container up, so no runner registered. Retried automatically; repeated failures pause this label until a runner succeeds or settings are saved.',
    },
    unclaimed_timeout: {
        label: 'Never claimed',
        help: 'The runner started but GitHub gave it no job before the unclaimed timeout. Retried automatically; repeated failures pause this label until a runner succeeds or settings are saved.',
    },
    lifetime_limit: {
        label: 'Hit time limit',
        help: 'The runner reached its maximum lifetime while the job was still running, so it was stopped and the job failed.',
    },
    lost: {
        label: 'Runner lost',
        help: 'The container stopped or stopped responding while its job was still running, so the job did not finish its steps.',
    },
    mismatched: {
        label: 'Stopped: job didn’t match its runner',
        help: 'The runner was given a job from another run, or its run turned out to be a blocked fork, so it was stopped and removed. That job did not finish and is not retried. After a mismatch, queued jobs under the runner’s label wait through a short backoff.',
    },
} as const satisfies Record<Exclude<StopReason, 'completed'>, { label: string; help: string }>;

export type ProblemReason = keyof typeof problemReasons;

export type Launch = Readonly<{
    id: string;
    jobId: number | null;
    repository: string;
    runnerName: string;
    profile: Profile;
    launchedAt: string;
    claimedAt: string | null;
    stoppedAt: string | null;
    stopReason: StopReason | null;
}>;

export type ProblemLaunch = Launch & { stoppedAt: string; stopReason: ProblemReason };

export type RunnerState = 'starting' | 'waiting' | 'running' | 'stopping';

export type Health = Readonly<{ status: 'needs_setup' | 'connected' | 'verified'; lastEventAt: string | null }>;

export type Installation = Readonly<{
    organization: string;
    appSlug: string | null;
    repositories: readonly string[];
    runnerVersion: string;
    runnerSupport: RunnerSupport | null;
    runnerDownload: ReportedDownload | null;
    update: ProductUpdate | null;
    lastJobs: Readonly<Record<string, string>>;
}>;

export type PullRequest = Readonly<{ number: number; title: string }>;

export type Run = Readonly<{ pullRequest?: PullRequest }>;

export const changeOutcomes = ['Running', 'Failed', 'Succeeded'] as const;
export type ChangeOutcome = (typeof changeOutcomes)[number];

export type Change = Readonly<{
    key: string;
    repoId: number;
    repository: string;
    branch: string;
    pullRequest: PullRequest | undefined;
    sha: string;
    runId: number;
    workflows: number;
    activeAt: string;
    seconds: number;
    outcome: ChangeOutcome;
}>;

export type Workflow = Readonly<{ runId: number; name: string; state: DisplayState | null }>;

export type Snapshot = Readonly<{
    snapshotAt: string;
    timeZone: string;
    series: Readonly<Partial<Record<Period, readonly Bucket[]>>>;
    installation: Installation;
    health: Health;
    limits: Readonly<Limits>;
    onboarding: Onboarding;
    liveRunners: readonly Readonly<{ launchId: string; label: string; state: RunnerState }>[];
    launches: readonly Launch[];
    stalled: readonly Readonly<{ repository: string; label: string; jobId: number | null }>[];
    jobs: readonly Job[];
    runs: Readonly<Record<string, Run>>;
    changes: readonly Change[];
    estimates: Readonly<Record<number, Estimate>>;
    blocked: readonly number[];
    spending: Spending | null;
}>;

export type Spending = Readonly<{ cap: number; spent: number; resetsAt: string }>;

export const spendingWarning = 0.8;

export function billingMonth(now: number) {
    const start = startOfMonth(new TZDate(now, 'UTC'));
    return { startsAt: start.getTime(), endsAt: addMonths(start, 1).getTime() };
}

export type QueueState = 'starting' | 'waiting' | 'paused' | 'dropped' | 'blocked' | 'capped';

const labelKey = (repository: string, label: string) => `${repository} ${label}`;

export function queuedRows({ jobs, launches, liveRunners, stalled, blocked, spending }: Snapshot) {
    const repositories = new Map(launches.map((launch) => [launch.id, launch.repository]));
    const live = new Set(liveRunners.map(({ launchId }) => launchId));
    const held = new Set(launches.filter(({ id }) => live.has(id)).map(({ jobId }) => jobId));
    const unassigned = countBy(
        liveRunners.filter(({ state }) => state === 'starting' || state === 'waiting'),
        ({ launchId, label }) => labelKey(repositories.get(launchId)!, label)
    );
    const state = (job: Job): QueueState => {
        if (blocked.includes(job.id)) return 'blocked';
        if (stalled.some((entry) => entry.jobId === job.id)) return 'dropped';
        if (stalled.some((entry) => entry.jobId === null && entry.repository === job.repository && entry.label === job.label)) return 'paused';
        const own = labelKey(job.repository, job.label);
        if (!unassigned[own]) return spending && spending.spent >= spending.cap ? 'capped' : 'waiting';
        unassigned[own]--;
        return 'starting';
    };
    return jobs.filter((job) => job.status === 'queued' && !held.has(job.id)).map((job) => ({ job, state: state(job) }));
}

export const runKey = ({ repository, runId, attempt }: Pick<Job, 'repository' | 'runId' | 'attempt'>) => `${repository}/${runId}/${attempt}`;

export const finishedLingerMs = 30_000;

export type BoardState = QueueState | 'running' | 'finished';

export type BoardRow = Readonly<{ job: Job; launch: Launch | undefined; state: BoardState; estimate?: Estimate }>;

export function boardRuns(snapshot: Snapshot, now: string): BoardRow[][] {
    const claimed = claimedLaunches(snapshot.launches);
    const live = new Set(snapshot.liveRunners.map(({ launchId }) => launchId));
    const queued = new Map(queuedRows(snapshot).map(({ job, state }) => [job.id, state]));
    const state = (job: Job, launch: Launch | undefined): BoardState | undefined => {
        if (job.status === 'completed') return elapsedMs(job.completedAt!, now) < finishedLingerMs ? 'finished' : undefined;
        if (job.status === 'in_progress') return launch && live.has(launch.id) ? 'running' : undefined;
        return queued.get(job.id);
    };
    const rows = snapshot.jobs.flatMap((job): BoardRow[] => {
        const launch = claimed.get(job.id);
        const own = state(job, launch);
        return own ? [{ job, launch, state: own, estimate: snapshot.estimates?.[job.id] }] : [];
    });
    const newest = Object.values(groupBy(rows.reverse(), ({ job }) => runKey(job))).map((run) => run.reverse());
    return sortBy(newest, [(run) => (run.some((row) => row.state === 'running') ? 0 : run.some((row) => row.state !== 'finished') ? 1 : 2)]);
}

export function idleRunners(snapshot: Snapshot, rows: readonly BoardRow[]) {
    const repositories = new Map(snapshot.launches.map((launch) => [launch.id, launch.repository]));
    const busy = new Set(rows.filter((row) => row.state === 'running').map((row) => row.launch!.id));
    const matched = countBy(
        rows.filter((row) => row.state === 'starting'),
        ({ job }) => labelKey(job.repository, job.label)
    );
    return snapshot.liveRunners.filter(({ launchId, label, state }) => {
        if (state === 'running' || busy.has(launchId)) return false;
        const own = labelKey(repositories.get(launchId)!, label);
        if (state === 'stopping' || !matched[own]) return true;
        matched[own]--;
        return false;
    }).length;
}

export const boardPageSize = 12;

export type BoardCard = Readonly<{ key: string; rows: readonly BoardRow[]; pullRequest: PullRequest | undefined }>;

export type Board = Readonly<{
    cards: readonly BoardCard[];
    page: number;
    pages: number;
    total: number;
    running: number;
    pending: number;
    idle: number;
}>;

const rowOrder = (row: BoardRow) => (row.state === 'running' ? 0 : row.state === 'finished' ? 2 : 1);

export const boardShows = [
    ['all', 'All'],
    ['running', 'Running'],
    ['pending', 'Pending'],
] as const;

export const boardGroups = [
    ['pr', 'By PR', 'PR'],
    ['job', 'By job', 'Job'],
] as const;

export type BoardQuery = Readonly<{ show: (typeof boardShows)[number][0]; group: (typeof boardGroups)[number][0]; page: number }>;

export const defaultBoardQuery: BoardQuery = { show: 'all', group: 'pr', page: 1 };

const isPending = (row: BoardRow) => row.state !== 'running' && row.state !== 'finished';

export function boardPage(snapshot: Snapshot, now: string, { show, group, page }: BoardQuery): Board {
    const rows = boardRuns(snapshot, now).flat();
    const shown = rows.filter((row) => show === 'all' || (show === 'running' ? row.state === 'running' : isPending(row)));
    const pullRequest = ({ job }: BoardRow) => snapshot.runs[runKey(job)].pullRequest;
    const key = (row: BoardRow) => {
        if (group === 'job') return `job:${row.job.id}`;
        const pull = pullRequest(row);
        return pull ? `${row.job.repository}#${pull.number}` : `${row.job.repository}:${row.job.branch}`;
    };
    const cards = sortBy(Object.values(groupBy(shown, key)), [(own) => Math.min(...own.map(rowOrder))]);
    const pages = Math.max(1, Math.ceil(cards.length / boardPageSize));
    const current = Math.min(page, pages);
    return {
        cards: cards.slice((current - 1) * boardPageSize, current * boardPageSize).map((own) => ({
            key: key(own[0]),
            rows: sortBy(own, [rowOrder]),
            pullRequest: pullRequest(own[0]),
        })),
        page: current,
        pages,
        total: cards.length,
        running: rows.filter((row) => row.state === 'running').length,
        pending: rows.filter(isPending).length,
        idle: idleRunners(snapshot, rows),
    };
}

export const listPrices = { since: '2026-11-13', vcpuSecond: 0.00002, memoryGibSecond: 0.0000025, diskGbSecond: 0.00000007 };

export function ratePerSecond(profile: Profile) {
    const { vcpu, memoryGib, diskGb } = sizeOf(profile);
    return vcpu * listPrices.vcpuSecond + memoryGib * listPrices.memoryGibSecond + diskGb * listPrices.diskGbSecond;
}

export const costHelp =
    'Upper-bound estimate at Cloudflare list price from container launch to stop, assuming full CPU. Excludes included allowances, Workers/Durable Object fees and egress. Not an invoice.';

type Metered = Pick<Launch, 'profile' | 'launchedAt' | 'stoppedAt'>;

export const cost = (launch: Metered | undefined, snapshotAt: string) =>
    launch ? (elapsedMs(launch.launchedAt, launch.stoppedAt ?? snapshotAt) / 1000) * ratePerSecond(launch.profile) : 0;
export const totalCost = (launches: readonly Metered[], snapshotAt: string) => launches.reduce((sum, launch) => sum + cost(launch, snapshotAt), 0);
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (value: number) => (value > 0 && value < 0.01 ? '<$0.01' : dollars.format(value));

export const isProblem = (launch: Launch): launch is ProblemLaunch => launch.stopReason !== null && launch.stopReason !== 'completed';

export const claimedLaunches = (launches: readonly Launch[]) =>
    new Map(launches.filter((launch) => launch.claimedAt).map((launch) => [launch.jobId, launch]));

export const results = ['Succeeded', 'Job failed', 'Runner problem', 'Canceled'] as const;
export type Result = (typeof results)[number] | 'Running' | 'Queued';

export const conclusions: Record<string, Result> = {
    success: 'Succeeded',
    neutral: 'Succeeded',
    failure: 'Job failed',
    timed_out: 'Job failed',
    startup_failure: 'Job failed',
    cancelled: 'Canceled',
    action_required: 'Canceled',
    stale: 'Canceled',
};
export const result = (job: Job, launch: Launch | undefined): Result =>
    claimedProblemReasons.some((reason) => reason === launch?.stopReason)
        ? 'Runner problem'
        : job.conclusion
          ? conclusions[job.conclusion]
          : job.status === 'queued'
            ? 'Queued'
            : 'Running';

export const periods = [1, 7, 30] as const;
export type Period = (typeof periods)[number];
export const defaultPeriod: Period = 7;
export const historyPeriod: Period = 30;
export const periodLabel = (days: Period) => (days === 1 ? 'Today' : `${days} days`);
export const periodPhrase = (days: Period) => (days === 1 ? 'today' : `in the last ${days} days`);
export const periodSchema = z.object({ days: z.literal(periods) });

export type Records = Readonly<{ jobs: readonly Job[]; launches: readonly Launch[] }>;

export const periodStart = (snapshotAt: string, days: number, timeZone: string) =>
    new Date(startOfDay(subDays(new TZDate(Date.parse(snapshotAt), timeZone), days - 1)).getTime()).toISOString();

const jobTime = (job: Job, claimed: ReturnType<typeof claimedLaunches>) => claimed.get(job.id)?.launchedAt ?? job.createdAt;

export function periodRecords(
    { jobs, launches, snapshotAt, timeZone }: Pick<Snapshot, 'jobs' | 'launches' | 'snapshotAt' | 'timeZone'>,
    days: number
): Records {
    const from = periodStart(snapshotAt, days, timeZone);
    const claimed = claimedLaunches(launches);
    const within = (time: string) => time >= from && time <= snapshotAt;
    return {
        jobs: jobs.filter((job) => within(jobTime(job, claimed))),
        launches: launches.filter((launch) => within(launch.launchedAt)),
    };
}

export function summarize({ jobs, launches }: Records, snapshotAt: string) {
    const claimed = claimedLaunches(launches);
    const finished = jobs.filter((job) => job.status === 'completed');
    const counted = finished.map((job) => result(job, claimed.get(job.id)));
    const count = (value: Result) => counted.filter((item) => item === value).length;
    return {
        run: finished.length,
        succeeded: count('Succeeded'),
        failed: count('Job failed'),
        canceled: count('Canceled'),
        problems: launches.filter(isProblem).length,
        cost: totalCost(launches, snapshotAt),
    };
}

export type Bucket = ReturnType<typeof summarize> & { at: string };

const hour = 3_600_000;

export function buckets({ jobs, launches }: Records, snapshotAt: string, days: number, timeZone: string): Bucket[] {
    const from = periodStart(snapshotAt, days, timeZone);
    const first = new TZDate(Date.parse(from), timeZone);
    const starts =
        days === 1
            ? range(Date.parse(from), Date.parse(snapshotAt) + 1, hour)
            : range(days).map((index) => startOfDay(addDays(first, index)).getTime());
    const claimed = claimedLaunches(launches);
    return starts.map((start, index) => {
        const end = starts[index + 1] ?? Infinity;
        const within = (time: string) => Date.parse(time) >= start && Date.parse(time) < end;
        const own = jobs.filter((job) => within(jobTime(job, claimed)));
        const outcomes = summarize({ jobs: own, launches: own.flatMap((job) => claimed.get(job.id) ?? []) }, snapshotAt);
        const opened = launches.filter((launch) => within(launch.launchedAt));
        return { at: new Date(start).toISOString(), ...outcomes, problems: opened.filter(isProblem).length, cost: totalCost(opened, snapshotAt) };
    });
}
