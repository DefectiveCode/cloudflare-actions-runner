import { countBy, groupBy, median, sortBy, uniqBy } from 'es-toolkit';
import { claimedLaunches, isProblem, problemReasons, result, summarize, type Records } from '../lib/activity';
import { secondsBetween, started } from '../lib/jobs';
import type { Job } from '../lib/proof';
import type { ReportWindow } from '../lib/schedule';
import { readCommitHistory, readPeriod } from './queries';

const listed = 5;

export type JobRef = Readonly<{ repoId: number; runId: number; repository: string; workflow: string; job: string; ref: string }>;

export type Totals = Readonly<{
    run: number;
    succeeded: number;
    failed: number;
    failedAttempts: number;
    canceled: number;
    problems: number;
    cost: number;
    successRate: number | null;
    reruns: number;
    recovered: number;
}>;

export type Report = Readonly<{
    current: Totals;
    previous: Totals;
    empty: boolean;
    failures: readonly (JobRef & { count: number })[];
    problems: readonly Readonly<{ label: string; count: number }>[];
    slowest: readonly Readonly<{ repository: string; workflow: string; seconds: number; runs: number; previousSeconds: number | null }>[];
    recovered: readonly JobRef[];
}>;

const jobRef = ({ repoId, runId, repository, workflowName, name, displayTitle, branch }: Job): JobRef => ({
    repoId,
    runId,
    repository,
    workflow: workflowName,
    job: name,
    ref: displayTitle || branch,
});

const jobKey = ({ repoId, workflowName, name }: Job) => JSON.stringify([repoId, workflowName, name]);

const execution = ({ runId, attempt }: Job) => `${runId}:${attempt}`;

function recoveredJobs(sql: SqlStorage, jobs: readonly Job[]) {
    const history = readCommitHistory(
        sql,
        uniqBy(jobs, ({ repoId, headSha }) => `${repoId}:${headSha}`)
    );
    const claimed = claimedLaunches(history.launches);
    const outcome = (job: Job) => result(job, claimed.get(job.id));
    const inPeriod = new Set(jobs.map(({ id, attempt }) => `${id}:${attempt}`));
    const sameJob = groupBy(history.jobs, ({ repoId, headSha, workflowName, name }) => JSON.stringify([repoId, headSha, workflowName, name]));
    return Object.values(sameJob).flatMap((executions) => {
        const decided = sortBy(
            executions.filter((job) => ['Succeeded', 'Job failed'].includes(outcome(job))),
            ['completedAt', 'attempt']
        );
        const passed = decided.find((job, index) => {
            const before = decided[index - 1];
            if (!before || !inPeriod.has(`${job.id}:${job.attempt}`)) return false;
            return outcome(before) === 'Job failed' && outcome(job) === 'Succeeded' && execution(before) !== execution(job);
        });
        return passed ? [passed] : [];
    });
}

function workflowDurations(jobs: readonly Job[]) {
    const timed = jobs.filter(started).filter((job) => job.attempt === 1 && job.completedAt !== null);
    const runs = Object.values(groupBy(timed, ({ repoId, runId }) => `${repoId}:${runId}`)).flatMap((run) =>
        Object.values(groupBy(run, ({ workflowName }) => workflowName)).map((own) => ({
            repository: own[0].repository,
            workflow: own[0].workflowName,
            seconds: secondsBetween(sortBy(own, ['startedAt'])[0].startedAt!, sortBy(own, ['completedAt']).at(-1)!.completedAt!),
        }))
    );
    return Object.values(groupBy(runs, ({ repository, workflow }) => JSON.stringify([repository, workflow]))).map((own) => ({
        repository: own[0].repository,
        workflow: own[0].workflow,
        seconds: Math.round(median(own.map(({ seconds }) => seconds))),
        runs: own.length,
    }));
}

const failedJobs = (jobs: readonly Job[], { launches }: Records) => {
    const claimed = claimedLaunches(launches);
    return jobs.filter((job) => result(job, claimed.get(job.id)) === 'Job failed');
};

function totals(sql: SqlStorage, records: ReturnType<typeof readPeriod>, now: string) {
    const { run, succeeded, failed, canceled, problems, cost } = summarize({ jobs: records.latest, launches: records.launches }, now);
    const failedAttempts = failedJobs(records.jobs, records).length;
    const recovered = recoveredJobs(sql, records.jobs);
    const reruns = uniqBy(
        records.jobs.filter((job) => job.attempt > 1),
        ({ repoId, runId, attempt }) => `${repoId}:${runId}:${attempt}`
    ).length;
    const decided = run - canceled;
    const successRate = decided ? succeeded / decided : null;
    const values: Totals = { run, succeeded, failed, failedAttempts, canceled, problems, cost, successRate, reruns, recovered: recovered.length };
    return { values, recovered };
}

export function readReport(sql: SqlStorage, { previous, from, to }: ReportWindow, now = new Date().toISOString()): Report {
    const records = readPeriod(sql, from, to);
    const before = readPeriod(sql, previous, from);
    const current = totals(sql, records, now);
    const failed = failedJobs(records.latest, records);
    const earlier = new Map(workflowDurations(before.jobs).map((workflow) => [`${workflow.repository} ${workflow.workflow}`, workflow.seconds]));
    return {
        current: current.values,
        previous: totals(sql, before, now).values,
        empty: !records.jobs.length && !records.launches.length,
        failures: sortBy(Object.values(groupBy(failed, jobKey)), [(own) => -own.length])
            .slice(0, listed)
            .map((own) => ({ ...jobRef(own.at(-1)!), count: own.length })),
        problems: Object.entries(countBy(records.launches.filter(isProblem), ({ stopReason }) => stopReason)).map(([reason, count]) => ({
            label: problemReasons[reason as keyof typeof problemReasons].label,
            count,
        })),
        slowest: sortBy(workflowDurations(records.jobs), [({ seconds }) => -seconds])
            .slice(0, listed)
            .map((workflow) => ({ ...workflow, previousSeconds: earlier.get(`${workflow.repository} ${workflow.workflow}`) ?? null })),
        recovered: current.recovered.slice(0, listed).map(jobRef),
    };
}
