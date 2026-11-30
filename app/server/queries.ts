import { periodStart, type Run, type Snapshot } from '../lib/activity';
import { claimedProblemReasons, runnerProfile, runnerVersion } from '../lib/cloudflare';
import type { Limits } from '../lib/limits';
import { onboardingHealth, type Onboarding } from '../lib/onboarding';
import type { Job } from '../lib/proof';
import { searchIndex, searchLimits, searchTerms, type SearchResults } from '../lib/search';

type JobRow = Omit<Job, 'steps'> & { prNumber: number | null; prTitle: string };

const iso = (column: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${column} / 1000.0, 'unixepoch')`;

const assigned = 'launches.repo_id = jobs.repo_id AND launches.runner_id = jobs.runner_id AND launches.claimed_at IS NOT NULL';

const jobSource = `jobs
    JOIN repositories ON repositories.repo_id = jobs.repo_id
    LEFT JOIN runs ON runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id AND runs.attempt = jobs.attempt
    LEFT JOIN launches ON ${assigned}`;

const searchable = "(launches.name IS NOT NULL OR jobs.status = 'completed')";

const newestFirst = 'jobs.queued_at DESC, jobs.job_id DESC';

function records(sql: SqlStorage, where: string, ...values: SqlStorageValue[]) {
    const rows = sql
        .exec(
            `SELECT jobs.job_id AS id, jobs.run_id AS runId, jobs.attempt, jobs.name, repositories.full_name AS repository,
                COALESCE(runs.head_branch, '') AS branch, jobs.html_url AS htmlUrl, jobs.status, jobs.conclusion,
                ${iso('jobs.queued_at')} AS createdAt, ${iso('jobs.started_at')} AS startedAt, ${iso('jobs.completed_at')} AS completedAt,
                launches.name AS runnerName, jobs.runner_id AS runnerId, COALESCE(launches.profile, ?) AS profile, jobs.label,
                COALESCE(runs.head_sha, '') AS headSha, COALESCE(jobs.workflow_name, '') AS workflowName,
                COALESCE(runs.workflow_path, '') AS workflowPath, COALESCE(runs.event, '') AS event, COALESCE(runs.actor, '') AS actor,
                COALESCE(runs.title, '') AS displayTitle, NULL AS runnerGroup, runs.pr_number AS prNumber, COALESCE(runs.title, '') AS prTitle
            FROM ${jobSource}
            WHERE ${where}
            ORDER BY jobs.queued_at, jobs.job_id`,
            runnerProfile,
            ...values
        )
        .toArray() as unknown as JobRow[];
    const runs: Record<number, Run> = Object.fromEntries(
        rows.map(({ runId, prNumber, prTitle }) => [runId, prNumber === null ? {} : { pullRequest: { number: prNumber, title: prTitle } }])
    );
    return { jobs: rows.map(({ prNumber, prTitle, ...job }): Job => ({ ...job, steps: [] })), runs };
}

function launchRecords(sql: SqlStorage, where: string, ...values: SqlStorageValue[]) {
    return sql
        .exec(
            `SELECT launches.name AS id, jobs.job_id AS jobId, repositories.full_name AS repository, launches.name AS runnerName, launches.profile,
                ${iso('launches.launched_at')} AS launchedAt, ${iso('launches.claimed_at')} AS claimedAt, ${iso('launches.stopped_at')} AS stoppedAt,
                CASE
                    WHEN launches.stopped_at IS NULL THEN NULL
                    WHEN launches.stop_reason IN (SELECT value FROM json_each(?)) AND jobs.completed_at <= launches.stopped_at THEN 'completed'
                    ELSE launches.stop_reason
                END AS stopReason
            FROM launches
            JOIN repositories ON repositories.repo_id = launches.repo_id
            LEFT JOIN jobs ON ${assigned}
            WHERE ${where}
            ORDER BY launches.launched_at, launches.name`,
            JSON.stringify(claimedProblemReasons),
            ...values
        )
        .toArray() as unknown as Snapshot['launches'][number][];
}

export function readSnapshot(
    sql: SqlStorage,
    days: number,
    { limits, connected, limitsConfirmed }: { limits: Limits; connected: boolean; limitsConfirmed: boolean }
): Snapshot {
    const snapshotAt = new Date().toISOString();
    const from = Date.parse(periodStart(snapshotAt, days));
    const repositories = sql
        .exec<{ full_name: string }>('SELECT full_name FROM repositories ORDER BY full_name')
        .toArray()
        .map(({ full_name }) => full_name);
    const { firstJob } = sql
        .exec<{ firstJob: Onboarding['firstJob'] }>(
            `SELECT CASE
                WHEN EXISTS (SELECT 1 FROM jobs JOIN launches ON ${assigned} WHERE jobs.conclusion = 'success' AND launches.stopped_at IS NOT NULL)
                    THEN 'succeeded'
                WHEN EXISTS (SELECT 1 FROM jobs WHERE status = 'in_progress') THEN 'running'
                WHEN EXISTS (SELECT 1 FROM jobs WHERE status = 'queued') THEN 'queued'
                ELSE 'none'
            END AS firstJob`
        )
        .one();
    const onboarding: Onboarding = {
        githubApp: connected ? 'registered' : 'none',
        repositories: repositories.length,
        limitsConfirmed,
        firstJob,
    };
    const { lastEventAt } = sql.exec<{ lastEventAt: string | null }>(`SELECT ${iso('MAX(received_at)')} AS lastEventAt FROM deliveries`).one();
    return {
        snapshotAt,
        installation: { organization: repositories[0]?.split('/')[0] ?? '', repositories, runnerVersion },
        health: { status: onboardingHealth(onboarding), lastEventAt },
        limits,
        onboarding,
        liveRunners: sql
            .exec(
                `SELECT name AS launchId, CASE
                    WHEN stop_requested_at IS NOT NULL OR exited_at IS NOT NULL THEN 'stopping'
                    WHEN claimed_at IS NOT NULL THEN 'running'
                    WHEN runner_id IS NOT NULL THEN 'waiting'
                    ELSE 'starting'
                END AS state
                FROM launches WHERE stopped_at IS NULL ORDER BY launched_at, name`
            )
            .toArray() as unknown as Snapshot['liveRunners'],
        launches: launchRecords(sql, 'launches.launched_at >= ? OR launches.stopped_at IS NULL OR jobs.queued_at >= ?', from, from),
        stalled: sql
            .exec(
                `SELECT repositories.full_name AS repository, labels.label, NULL AS jobId
                FROM labels JOIN repositories ON repositories.repo_id = labels.repo_id
                WHERE labels.failures > ? AND EXISTS (
                    SELECT 1 FROM jobs WHERE jobs.repo_id = labels.repo_id AND jobs.label = labels.label AND jobs.status = 'queued'
                )
                UNION ALL
                SELECT repositories.full_name, jobs.label, jobs.job_id
                FROM jobs JOIN repositories ON repositories.repo_id = jobs.repo_id
                WHERE jobs.status = 'queued' AND jobs.misses > ?
                ORDER BY repository, label, jobId`,
                limits.retries,
                limits.retries
            )
            .toArray() as unknown as Snapshot['stalled'],
        ...records(
            sql,
            `jobs.status = 'queued'
                OR (jobs.status = 'completed' AND launches.name IS NULL AND jobs.queued_at >= ?)
                OR (launches.name IS NOT NULL AND (jobs.queued_at >= ? OR launches.launched_at >= ? OR launches.stopped_at IS NULL))`,
            from,
            from,
            from
        ),
    };
}

const everyTerm = (test: string) => `NOT EXISTS (SELECT 1 FROM json_each(?) AS term WHERE NOT ifnull(${test}, 0))`;
const contains = (...columns: string[]) => columns.map((column) => `instr(lower(${column}), term.value ->> 'text') > 0`).join(' OR ');
const numbered = "instr(runs.pr_number, term.value ->> 'number') = 1";
const sha = "length(term.value ->> 'text') >= 4 AND instr(runs.head_sha, term.value ->> 'text') = 1";

const grouped = (key: string, test: string, limit: number) => `${searchable} AND (jobs.repo_id, ${key}) IN (
    SELECT jobs.repo_id, ${key} FROM ${jobSource}
    WHERE ${searchable} AND ${key} IS NOT NULL AND ${everyTerm(test)}
    GROUP BY jobs.repo_id, ${key}
    ORDER BY MAX(jobs.queued_at) DESC
    LIMIT ${limit}
)`;

export function searchRecords(sql: SqlStorage, query: string): SearchResults {
    const terms = JSON.stringify(searchTerms(query));
    const index = (where: string) => {
        const found = records(sql, where, terms);
        const names = JSON.stringify(found.jobs.map((job) => job.runnerName));
        return searchIndex({ ...found, launches: launchRecords(sql, 'launches.name IN (SELECT value FROM json_each(?))', names) });
    };
    const text = ['repositories.full_name', 'runs.head_branch'];
    return {
        pullRequests: index(grouped('runs.pr_number', `${numbered} OR ${contains(...text, 'runs.title')}`, searchLimits.pullRequests)).pullRequests,
        branches: index(grouped('runs.head_branch', contains(...text), searchLimits.branches)).branches,
        jobs: index(
            `jobs.rowid IN (
                SELECT jobs.rowid FROM ${jobSource}
                WHERE ${searchable} AND ${everyTerm(`${numbered} OR ${sha} OR ${contains(...text, 'jobs.name', 'jobs.workflow_name', 'runs.title')}`)}
                ORDER BY ${newestFirst}
                LIMIT ${searchLimits.jobs}
            )`
        ).jobs,
    };
}
