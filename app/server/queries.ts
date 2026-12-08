import {
    billingMonth,
    buckets,
    conclusions,
    finishedLingerMs,
    isProblem,
    periods,
    periodRecords,
    periodStart,
    runKey,
    totalCost,
    type Change,
    type ChangeOutcome,
    type Run,
    type RunRecords,
    type Snapshot,
    type Workflow,
} from '../lib/activity';
import { groupBy, sortBy, uniq, uniqBy } from 'es-toolkit';
import { parseLabel, claimedProblemReasons, runnerVersion } from '../lib/cloudflare';
import type { Limits } from '../lib/limits';
import { onboardingHealth, type Onboarding } from '../lib/onboarding';
import { productUpdate, type ProductRelease } from '../lib/product';
import type { RunnerOutput } from '../lib/runner-log';
import { runnersInUse, type RunnerAttempt, type RunnerRelease } from '../lib/runner-version';
import { jobStatuses, supersededJobs } from '../lib/jobs';
import type { Job } from '../lib/proof';
import { minimumSamples, sampleWindow, type Estimate } from '../lib/estimate';
import { searchLimits, searchTerms, type SearchHit, type SearchResults } from '../lib/search';

type JobRow = Job & { prNumber: number | null; prTitle: string };

const iso = (column: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${column} / 1000.0, 'unixepoch')`;

export const assigned = 'launches.repo_id = jobs.repo_id AND launches.runner_id = jobs.runner_id AND launches.claimed_at IS NOT NULL';

const branch = 'COALESCE(runs.head_branch, jobs.head_branch)';

const commit = 'COALESCE(runs.head_sha, jobs.head_sha)';

const stopReason = `CASE
    WHEN launches.stopped_at IS NULL THEN NULL
    WHEN launches.stop_reason = 'mismatched' THEN launches.stop_reason
    WHEN launches.stop_reason = 'abandoned' THEN iif(jobs.conclusion = 'failure', 'lost', 'completed')
    WHEN launches.stop_reason IN (SELECT value FROM json_each(?)) AND jobs.completed_at <= launches.stopped_at THEN 'completed'
    ELSE launches.stop_reason
END`;

const outcome = `CASE
    WHEN ${stopReason} IN (SELECT value FROM json_each(?)) THEN 'Runner problem'
    ELSE COALESCE((SELECT value FROM json_each(?) WHERE key = jobs.conclusion), 'Running')
END`;

const outcomeValues = [JSON.stringify(claimedProblemReasons), JSON.stringify(claimedProblemReasons), JSON.stringify(conclusions)];

const jobRuns = 'LEFT JOIN runs ON runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id AND runs.attempt = jobs.attempt';

const jobJoins = `JOIN repositories ON repositories.repo_id = jobs.repo_id
    ${jobRuns}`;

const jobSource = `jobs
    ${jobJoins}
    LEFT JOIN launches ON ${assigned}`;

const notSkipped = "jobs.conclusion IS NOT 'skipped'";

const newestFirst = 'jobs.queued_at DESC, jobs.job_id DESC, jobs.attempt DESC';

const notSuperseded = '(jobs.job_id, jobs.attempt) NOT IN (SELECT value ->> 0, value ->> 1 FROM json_each(?))';

export const rerunJobsSql = (where: string) => `SELECT repo_id AS repoId, run_id AS runId, job_id AS id, name, attempt, conclusion FROM jobs
    WHERE (repo_id, run_id) IN (SELECT repo_id, run_id FROM jobs WHERE attempt > 1 AND ${where})`;

function supersededIds(sql: SqlStorage, where = '1', ...values: SqlStorageValue[]) {
    const rows = sql
        .exec<{ repoId: number; runId: number; id: number; name: string | null; attempt: number; conclusion: string | null }>(
            rerunJobsSql(where),
            ...values
        )
        .toArray();
    const superseded = supersededJobs(rows, ({ repoId, runId, name, ...job }) => ({ key: `${repoId}/${runId}/${name}`, ...job }));
    return JSON.stringify([...superseded].map(({ id, attempt }) => [id, attempt]));
}

const periodLaunches =
    'SELECT rowid FROM launches WHERE launched_at >= ? UNION ALL SELECT rowid FROM launches WHERE stopped_at IS NULL OR stopped_at >= ?';

export const recordsSql = (
    where: string
) => `SELECT jobs.job_id AS id, jobs.repo_id AS repoId, jobs.run_id AS runId, jobs.attempt, jobs.name, repositories.full_name AS repository,
                COALESCE(${branch}, '') AS branch, jobs.html_url AS htmlUrl, jobs.status, jobs.conclusion,
                ${iso('jobs.queued_at')} AS createdAt, ${iso('jobs.started_at')} AS startedAt, ${iso('jobs.completed_at')} AS completedAt,
                launches.name AS runnerName, jobs.runner_id AS runnerId, COALESCE(launches.profile, replace(substr(jobs.label, instr(jobs.label, '/') + 1), 'runner=', '')) AS profile, jobs.label,
                COALESCE(${commit}, '') AS headSha, COALESCE(jobs.workflow_name, '') AS workflowName,
                COALESCE(runs.workflow_path, '') AS workflowPath, COALESCE(runs.event, '') AS event, COALESCE(runs.actor, '') AS actor,
                COALESCE(runs.title, '') AS displayTitle, runs.pr_number AS prNumber, COALESCE(runs.title, '') AS prTitle
            FROM ${jobSource}
            WHERE (${where}) AND ${notSkipped}
            ORDER BY jobs.queued_at, jobs.job_id, jobs.attempt`;

function records(sql: SqlStorage, where: string, ...values: SqlStorageValue[]) {
    const rows = sql.exec(recordsSql(where), ...values).toArray() as unknown as JobRow[];
    const runs: Record<string, Run> = Object.fromEntries(
        rows.map((row) => [runKey(row), row.prNumber === null ? {} : { pullRequest: { number: row.prNumber, title: row.prTitle } }])
    );
    return { jobs: rows.map(({ prNumber, prTitle, ...job }): Job => job), runs };
}

function launchRecords(sql: SqlStorage, where: string, ...values: SqlStorageValue[]) {
    return sql
        .exec(
            `SELECT launches.name AS id, jobs.job_id AS jobId, repositories.full_name AS repository, launches.name AS runnerName, launches.profile,
                ${iso('launches.launched_at')} AS launchedAt, ${iso('launches.claimed_at')} AS claimedAt, ${iso('launches.stopped_at')} AS stoppedAt,
                ${stopReason} AS stopReason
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

export const periodJobs = `jobs.rowid IN (
    SELECT jobs.rowid FROM launches CROSS JOIN jobs ON ${assigned} WHERE launches.launched_at >= ? AND launches.launched_at < ?
    UNION ALL
    SELECT jobs.rowid FROM jobs LEFT JOIN launches ON ${assigned}
    WHERE jobs.status IN (${jobStatuses.map((status) => `'${status}'`).join(', ')}) AND jobs.queued_at >= ? AND jobs.queued_at < ? AND launches.name IS NULL
)`;

export const periodValues = (from: number, to: number) => [from, to, from, to];

export function readPeriod(sql: SqlStorage, from: number, to: number) {
    const values = periodValues(from, to);
    const superseded = supersededIds(sql, 'queued_at >= ?', from);
    return {
        jobs: records(sql, periodJobs, ...values).jobs,
        latest: records(sql, `${periodJobs} AND ${notSuperseded}`, ...values, superseded).jobs,
        launches: launchRecords(sql, 'launches.launched_at >= ? AND launches.launched_at < ?', from, to),
    };
}

const longestRunMs = 35 * 24 * 60 * 60 * 1000;

export const completedWithin =
    "jobs.status = 'completed' AND jobs.queued_at >= ? AND jobs.queued_at < ? AND jobs.completed_at >= ? AND jobs.completed_at < ?";

export const readCompleted = (sql: SqlStorage, from: number, to: number) => records(sql, completedWithin, from - longestRunMs, to, from, to).jobs;

export function readCommitHistory(sql: SqlStorage, commits: readonly { repoId: number; headSha: string }[]) {
    const where = '(jobs.repo_id, jobs.head_sha) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?))';
    const keys = JSON.stringify(commits.map(({ repoId, headSha }) => [repoId, headSha]));
    return { jobs: records(sql, where, keys).jobs, launches: launchRecords(sql, where, keys) };
}

export function readRunRecords(sql: SqlStorage, repoId: number, runId: number): RunRecords {
    const where = 'jobs.repo_id = ? AND jobs.run_id = ?';
    return {
        snapshotAt: new Date().toISOString(),
        jobs: records(sql, where, repoId, runId).jobs,
        launches: launchRecords(sql, where, repoId, runId),
    };
}

export function readRunnerOutput(sql: SqlStorage, name: string): RunnerOutput {
    const [launch] = launchRecords(sql, 'launches.name = ?', name);
    if (!launch || !isProblem(launch)) return { log: null, exit: null };
    return sql.exec<RunnerOutput>('SELECT log, exit_detail AS exit FROM launches WHERE name = ?', name).one();
}

export const latestFork = (repo: string, run: string) =>
    `(SELECT fork FROM runs WHERE runs.repo_id = ${repo} AND runs.run_id = ${run} ORDER BY attempt DESC LIMIT 1)`;

export function readSpending(sql: SqlStorage, cap: number | null, now: number) {
    if (cap === null) return null;
    const { startsAt, endsAt } = billingMonth(now);
    const launches = sql
        .exec(
            `SELECT profile, ${iso('max(started_at, ?1)')} AS launchedAt, ${iso('stopped_at')} AS stoppedAt FROM launches
            WHERE started_at IS NOT NULL AND (stopped_at IS NULL OR stopped_at > ?1)`,
            startsAt
        )
        .toArray() as unknown as Snapshot['launches'][number][];
    return { cap, spent: totalCost(launches, new Date(now).toISOString()), resetsAt: new Date(endsAt).toISOString() };
}

export function readLaunchedRuns(sql: SqlStorage, since: number) {
    const launched = sql
        .exec<{ repoId: number; repository: string; label: string; latest: number }>(
            `SELECT launches.repo_id AS repoId, repositories.full_name AS repository, launches.label, MAX(launches.launched_at) AS latest
            FROM launches JOIN repositories ON repositories.repo_id = launches.repo_id
            WHERE launches.launched_at >= ? GROUP BY launches.repo_id, launches.label`,
            since
        )
        .toArray()
        .map(({ label, ...launch }) => ({ ...launch, runId: Number(parseLabel(label)!.runId) }));
    const commits = new Map(
        sql
            .exec<{ repoId: number; runId: number; headSha: string }>(
                `SELECT jobs.repo_id AS repoId, jobs.run_id AS runId, MAX(${commit}) AS headSha FROM jobs ${jobRuns}
                WHERE jobs.run_id IN (SELECT value FROM json_each(?)) AND ${commit} IS NOT NULL GROUP BY jobs.repo_id, jobs.run_id`,
                JSON.stringify(launched.map(({ runId }) => runId))
            )
            .toArray()
            .map(({ repoId, runId, headSha }) => [`${repoId}:${runId}`, headSha])
    );
    return launched.flatMap((launch) => {
        const headSha = commits.get(`${launch.repoId}:${launch.runId}`);
        return headSha ? [{ ...launch, headSha }] : [];
    });
}

export const readCommitRunIds = (sql: SqlStorage, repoId: number, headSha: string) =>
    sql
        .exec<{ runId: number }>(
            `SELECT DISTINCT jobs.run_id AS runId FROM jobs ${jobRuns} WHERE jobs.repo_id = ? AND ${commit} = ? ORDER BY jobs.run_id`,
            repoId,
            headSha
        )
        .toArray()
        .map(({ runId }) => runId);

export const readRunCommit = (sql: SqlStorage, repoId: number, runId: number) =>
    sql
        .exec<{ headSha: string | null }>(
            `SELECT ${commit} AS headSha FROM jobs ${jobRuns} WHERE jobs.repo_id = ? AND jobs.run_id = ? ORDER BY jobs.attempt DESC LIMIT 1`,
            repoId,
            runId
        )
        .toArray()[0]?.headSha;

export function readRunCheck(sql: SqlStorage, repoId: number, runId: number, retries: number) {
    const superseded = supersededIds(sql, 'repo_id = ? AND run_id = ?', repoId, runId);
    const { jobs } = records(sql, `jobs.repo_id = ? AND jobs.run_id = ? AND ${notSuperseded}`, repoId, runId, superseded);
    if (!jobs.length) return null;
    const label = `cloudflare=${runId}/`;
    const attempt = Math.max(...jobs.map((job) => job.attempt));
    const started = (own: typeof jobs) => Math.min(...own.map((job) => Date.parse(job.createdAt)));
    const attemptStarted = started(jobs.filter((job) => job.attempt === attempt));
    const listed = new Set(jobs.map((job) => job.id));
    const launches = launchRecords(
        sql,
        'launches.repo_id = ? AND substr(launches.label, 1, ?) = ? AND launches.launched_at >= ?',
        repoId,
        label.length,
        label,
        started(jobs)
    ).filter(({ jobId, launchedAt }) => (jobId === null ? Date.parse(launchedAt) >= attemptStarted : listed.has(jobId)));
    const givenUp = sql
        .exec<{ id: number }>(
            `SELECT jobs.job_id AS id FROM jobs LEFT JOIN labels ON labels.repo_id = jobs.repo_id AND labels.label = jobs.label
            WHERE jobs.repo_id = ? AND jobs.run_id = ? AND jobs.status = 'queued' AND (jobs.misses > ? OR labels.failures > ?)`,
            repoId,
            runId,
            retries,
            retries
        )
        .toArray();
    const { event } = jobs[0];
    return { runId, attempt, event, jobs, launches, givenUp: new Set(givenUp.map(({ id }) => id)) };
}

type ChangeJob = {
    repoId: number;
    repository: string;
    branch: string;
    prNumber: number | null;
    title: string;
    sha: string;
    jobId: number;
    name: string;
    status: string;
    runId: number;
    attempt: number;
    workflow: string;
    activeAt: number;
    ranMs: number;
    outcome: string;
};

function changeJobs(sql: SqlStorage, where: string, ...values: SqlStorageValue[]) {
    return sql
        .exec(
            `SELECT jobs.repo_id AS repoId, repositories.full_name AS repository, COALESCE(${branch}, '') AS branch, runs.pr_number AS prNumber,
                COALESCE(runs.title, '') AS title, COALESCE(${commit}, '') AS sha, jobs.job_id AS jobId, jobs.name, jobs.status, jobs.run_id AS runId, jobs.attempt,
                COALESCE(jobs.workflow_name, '') AS workflow, COALESCE(jobs.completed_at, jobs.started_at, jobs.queued_at) AS activeAt,
                CASE WHEN launches.name IS NULL THEN 0 ELSE COALESCE(jobs.completed_at - jobs.started_at, 0) END AS ranMs, ${outcome} AS outcome
            FROM ${jobSource}
            WHERE (${where}) AND ${notSuperseded} AND ${notSkipped}
            ORDER BY ${newestFirst}`,
            ...outcomeValues,
            ...values,
            supersededIds(sql)
        )
        .toArray() as unknown as ChangeJob[];
}

const rollup = (jobs: ChangeJob[]): ChangeOutcome =>
    jobs.some((job) => job.outcome === 'Running')
        ? 'Running'
        : jobs.some((job) => job.outcome === 'Job failed' || job.outcome === 'Runner problem')
          ? 'Failed'
          : 'Succeeded';

function readChanges(sql: SqlStorage, from: number): Change[] {
    const grouped = groupBy(changeJobs(sql, 'jobs.queued_at >= ?', from), (job) =>
        job.prNumber === null ? `${job.repoId}:${job.branch}` : `${job.repoId}#${job.prNumber}`
    );
    const changes = Object.entries(grouped).map(([key, jobs]): Change => {
        const [newest] = jobs;
        const ofCommit = Object.values(
            groupBy(
                jobs.filter((job) => job.sha === newest.sha),
                (job) => job.runId
            )
        );
        const runs = sortBy(ofCommit, [(run) => -run[0].runId]);
        const relevant = runs.find((run) => rollup(run) === 'Failed') ?? runs.find((run) => rollup(run) === 'Running') ?? runs[0];
        const current = runs.flat();
        return {
            key,
            repoId: newest.repoId,
            repository: newest.repository,
            branch: newest.branch,
            pullRequest: newest.prNumber === null ? undefined : { number: newest.prNumber, title: newest.title },
            sha: newest.sha,
            runId: relevant[0].runId,
            workflows: runs.length,
            activeAt: new Date(Math.max(...jobs.map(({ activeAt }) => activeAt))).toISOString(),
            seconds: Math.round(current.reduce((total, job) => total + job.ranMs, 0) / 1000),
            outcome: rollup(current),
        };
    });
    return sortBy(changes, [({ activeAt }) => -Date.parse(activeAt)]);
}

const workflowState = (jobs: ChangeJob[], starting: ReadonlySet<number>) => {
    if (jobs.some((job) => job.status === 'in_progress')) return 'running';
    if (jobs.some((job) => job.status === 'queued' && starting.has(job.jobId))) return 'starting';
    if (jobs.some((job) => job.status !== 'completed')) return 'queued';
    return rollup(jobs) === 'Failed' ? 'failed' : 'succeeded';
};

export function readWorkflows(sql: SqlStorage, repoId: number, runId: number, starting: ReadonlySet<number>): Workflow[] {
    const commitRuns = sql
        .exec<{ runId: number; path: string }>(
            `WITH commits AS (
                SELECT run_id, head_sha, COALESCE(workflow_path, '') AS path FROM runs WHERE repo_id = ?1
                UNION ALL
                SELECT run_id, head_sha, '' FROM jobs
                WHERE repo_id = ?1 AND NOT EXISTS (SELECT 1 FROM runs WHERE runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id)
            )
            SELECT run_id AS runId, path FROM commits WHERE head_sha IN (SELECT head_sha FROM commits WHERE run_id = ?2)`,
            repoId,
            runId
        )
        .toArray();
    const jobs = changeJobs(
        sql,
        'jobs.repo_id = ? AND jobs.run_id IN (SELECT value FROM json_each(?))',
        repoId,
        JSON.stringify(commitRuns.map((run) => run.runId))
    );
    return sortBy(
        uniqBy(commitRuns, (run) => run.runId),
        ['runId']
    ).map(({ runId: id, path }) => {
        const own = jobs.filter((job) => job.runId === id);
        const file = path
            .split('@')[0]
            .split('/')
            .at(-1)!
            .replace(/\.ya?ml$/, '');
        return { runId: id, name: own[0]?.workflow || file || `Run ${id}`, state: own.length ? workflowState(own, starting) : null };
    });
}

const workflowFile = (table: string) => `substr(${table}.workflow_path, 1, instr(${table}.workflow_path || '@', '@') - 1)`;

export function estimateSql(where: string) {
    return `WITH targets AS (
            SELECT jobs.job_id, jobs.repo_id, jobs.name, ${workflowFile('runs')} AS path
            FROM jobs
            LEFT JOIN runs ON runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id AND runs.attempt = jobs.attempt
            WHERE ${where}
        ), samples AS (
            SELECT keys.repo_id, keys.name, keys.path, done.completed_at - done.started_at AS ms,
                ROW_NUMBER() OVER (PARTITION BY keys.repo_id, keys.path, keys.name ORDER BY done.completed_at DESC, done.job_id DESC) AS recent
            FROM (SELECT DISTINCT repo_id, name, path FROM targets WHERE path IS NOT NULL) AS keys
            JOIN jobs AS done ON done.repo_id = keys.repo_id AND done.name = keys.name AND done.status = 'completed'
                AND done.conclusion = 'success' AND done.started_at IS NOT NULL
            JOIN runs AS ran ON ran.repo_id = done.repo_id AND ran.run_id = done.run_id AND ran.attempt = done.attempt
                AND ${workflowFile('ran')} = keys.path
        ), ranked AS (
            SELECT *, ROW_NUMBER() OVER (PARTITION BY repo_id, path, name ORDER BY ms) AS position,
                COUNT(*) OVER (PARTITION BY repo_id, path, name) AS total
            FROM samples WHERE recent <= ${sampleWindow}
        ), medians AS (
            SELECT repo_id, path, name, total, AVG(ms) AS ms FROM ranked
            WHERE position IN ((total + 1) / 2, (total + 2) / 2)
            GROUP BY repo_id, path, name
        )
        SELECT targets.job_id AS id, COALESCE(medians.total, 0) AS samples,
            CASE WHEN medians.total >= ${minimumSamples} THEN MAX(1, CAST(ROUND(medians.ms / 1000.0) AS INTEGER)) END AS expectedSeconds
        FROM targets LEFT JOIN medians USING (repo_id, path, name)`;
}

export function readEstimates(sql: SqlStorage, where: string, ...values: SqlStorageValue[]): Record<number, Estimate> {
    const rows = sql.exec<{ id: number; samples: number; expectedSeconds: number | null }>(estimateSql(where), ...values).toArray();
    return Object.fromEntries(rows.map(({ id, ...estimate }) => [id, estimate]));
}

export function readSnapshot(
    sql: SqlStorage,
    days: number,
    {
        limits,
        app,
        limitsConfirmed,
        releases,
        productRelease,
        attempt,
        timeZone,
    }: {
        limits: Limits;
        app?: { slug: string; owner: string };
        limitsConfirmed: boolean;
        releases: RunnerRelease[];
        productRelease: ProductRelease | null;
        attempt: RunnerAttempt | undefined;
        timeZone: string;
    }
): Snapshot {
    const snapshotAt = new Date().toISOString();
    const from = Date.parse(periodStart(snapshotAt, days, timeZone));
    const until = Date.parse(snapshotAt);
    const lingering = until - finishedLingerMs;
    const installed = sql
        .exec<{ full_name: string }>('SELECT full_name FROM repositories WHERE installed = 1 ORDER BY full_name')
        .toArray()
        .map(({ full_name }) => full_name);
    const [seen] = sql.exec<{ full_name: string }>('SELECT full_name FROM repositories ORDER BY full_name LIMIT 1').toArray();
    const { firstJob } = sql
        .exec<{ firstJob: Onboarding['firstJob'] }>(
            `SELECT CASE
                WHEN EXISTS (
                    SELECT 1 FROM launches CROSS JOIN jobs ON ${assigned}
                    WHERE launches.stopped_at > 0 AND launches.cleanup IS NOT NULL AND ${outcome} = 'Succeeded'
                ) THEN 'succeeded'
                WHEN EXISTS (SELECT 1 FROM jobs WHERE status = 'in_progress') THEN 'running'
                WHEN EXISTS (SELECT 1 FROM jobs WHERE status = 'queued') THEN 'queued'
                ELSE 'none'
            END AS firstJob`,
            ...outcomeValues
        )
        .one();
    const onboarding: Onboarding = {
        githubApp: app ? 'registered' : 'none',
        repositories: installed.length,
        limitsConfirmed,
        firstJob,
    };
    const { lastEventAt } = sql.exec<{ lastEventAt: string | null }>(`SELECT ${iso('MAX(received_at)')} AS lastEventAt FROM deliveries`).one();
    const snapshot: Omit<Snapshot, 'series'> = {
        snapshotAt,
        timeZone,
        installation: {
            organization: app?.owner ?? seen?.full_name.split('/')[0] ?? '',
            appSlug: app?.slug ?? null,
            repositories: installed,
            ...runnersInUse(runnerVersion, releases, snapshotAt, attempt),
            update: productUpdate(productRelease, typeof __SOURCE_REPOSITORY__ === 'string' ? __SOURCE_REPOSITORY__ : undefined),
            lastJobs: Object.fromEntries(
                sql
                    .exec<{ repository: string; at: string }>(
                        `SELECT repositories.full_name AS repository, ${iso('MAX(jobs.queued_at)')} AS at
                        FROM jobs JOIN repositories ON repositories.repo_id = jobs.repo_id GROUP BY jobs.repo_id`
                    )
                    .toArray()
                    .map(({ repository, at }) => [repository, at])
            ),
        },
        health: { status: onboardingHealth(onboarding), lastEventAt },
        limits,
        onboarding,
        liveRunners: sql
            .exec(
                `SELECT name AS launchId, label, CASE
                    WHEN stop_requested_at IS NOT NULL OR exited_at IS NOT NULL THEN 'stopping'
                    WHEN claimed_at IS NOT NULL THEN 'running'
                    WHEN runner_id IS NOT NULL THEN 'waiting'
                    ELSE 'starting'
                END AS state
                FROM launches WHERE stopped_at IS NULL ORDER BY launched_at, name`
            )
            .toArray() as unknown as Snapshot['liveRunners'],
        launches: launchRecords(sql, `launches.rowid IN (${periodLaunches})`, from, lingering),
        changes: readChanges(sql, from),
        estimates: readEstimates(sql, "jobs.status = 'in_progress'"),
        spending: readSpending(sql, limits.spendingCap, until),
        blocked: limits.forks
            ? []
            : sql
                  .exec<{ id: number }>(
                      `SELECT job_id AS id FROM jobs WHERE status = 'queued'
                      AND ${latestFork('jobs.repo_id', 'jobs.run_id')} = 1`
                  )
                  .toArray()
                  .map(({ id }) => id),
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
            `jobs.rowid IN (
                SELECT rowid FROM jobs WHERE status = 'queued'
                UNION ALL
                SELECT jobs.rowid FROM jobs LEFT JOIN launches ON ${assigned}
                WHERE jobs.status = 'completed' AND jobs.queued_at BETWEEN ? AND ? AND launches.name IS NULL
                UNION ALL
                SELECT rowid FROM jobs WHERE status = 'completed' AND queued_at >= ? AND completed_at BETWEEN ? AND ?
                UNION ALL
                SELECT jobs.rowid FROM launches JOIN jobs ON ${assigned} WHERE launches.rowid IN (${periodLaunches})
            )`,
            from,
            until,
            until - 86_400_000,
            lingering,
            until,
            from,
            lingering
        ),
    };
    return {
        ...snapshot,
        series: Object.fromEntries(
            periods
                .filter((period) => period <= days)
                .map((period) => [period, buckets(periodRecords(snapshot, period), snapshotAt, period, timeZone)])
        ),
    };
}

type Fields = { pullNumbers?: string[]; ids?: string[]; sha?: boolean; text: string[] };

const word = "term.value ->> 'text'";

const textColumns = ['repository', 'branch', 'workflow', 'name', 'title', 'actor'];

const trigram = 3;

const foldLimit = 64;

function caseFolds(terms: readonly { text: string }[]) {
    return uniq(terms.flatMap(({ text }) => [...text]))
        .filter((letter) => letter.codePointAt(0)! > 127)
        .flatMap((letter) => {
            const upper = [...letter.toUpperCase()];
            return upper.length === 1 && upper[0] !== letter ? [[upper[0].codePointAt(0)!, letter.codePointAt(0)!]] : [];
        })
        .slice(0, foldLimit);
}

const folded = (column: string, folds: number[][]) =>
    folds.reduce((expression, [upper, lower]) => `replace(${expression}, char(${upper}), char(${lower}))`, `lower(${column})`);

function matchRank({ pullNumbers = [], ids = [], sha, text }: Fields) {
    const numbers = [...pullNumbers.map((column) => [column, "term.value ->> 'pull'"]), ...ids.map((column) => [column, "term.value ->> 'id'"])];
    const hex = `length(${word}) >= 4`;
    const tests = (number: (column: string, value: string) => string, string: (column: string) => string, commit: string[]) =>
        [...numbers.map(([column, value]) => number(column, value)), ...text.map(string), ...(sha ? commit : [])].join(' OR ');
    const exact = [...numbers.map(([column, value]) => `CAST(${column} AS TEXT) = ${value}`), ...(sha ? [`${hex} AND sha = ${word}`] : [])];
    return `CASE
        ${exact.length ? `WHEN ${exact.join(' OR ')} THEN 0` : ''}
        WHEN ${text.map((column) => `${column}Key = ${word}`).join(' OR ')} THEN 1
        WHEN ${tests(
            (column, value) => `instr(${column}, ${value}) = 1`,
            (column) => `instr(${column}Key, ${word}) = 1`,
            [`${hex} AND instr(sha, ${word}) = 1`]
        )} THEN 2
        WHEN ${text.map((column) => `instr(${column}Key, ${word}) > 0`).join(' OR ')} THEN 3
    END`;
}

type SearchKind = keyof SearchResults;

type SearchRow = Omit<SearchHit, 'result' | 'at'> & { kind: SearchKind; queuedAt: number };

const searchKinds: Record<SearchKind, { group: string; where: string; fields: Fields }> = {
    pullRequests: {
        group: 'prNumber',
        where: 'prNumber IS NOT NULL',
        fields: { pullNumbers: ['prNumber'], sha: true, text: ['title', 'branch', 'repository', 'actor'] },
    },
    runs: {
        group: 'runId',
        where: '1',
        fields: { pullNumbers: ['prNumber'], ids: ['runId'], sha: true, text: ['title', 'workflow', 'branch', 'repository', 'actor'] },
    },
    jobs: {
        group: 'jobId',
        where: '1',
        fields: { ids: ['jobId'], sha: true, text: ['name', 'workflow', 'branch', 'repository', 'actor'] },
    },
    branches: { group: 'branch', where: "branch <> ''", fields: { text: ['branch', 'repository'] } },
};

const searchColumns = 'repoId, repository, runId, jobId, branch, sha, workflow, name, title, prNumber, queuedAt';

function ranked(kind: SearchKind) {
    const { group, where, fields } = searchKinds[kind];
    const rank = matchRank(fields);
    return `SELECT * FROM (
        SELECT '${kind}' AS kind, ${searchColumns}
        FROM (
            SELECT *, ROW_NUMBER() OVER (PARTITION BY repoId, ${group} ORDER BY score, queuedAt DESC, runId DESC, jobId DESC) AS position
            FROM (
                SELECT *, (SELECT iif(COUNT(${rank}) = COUNT(*), IFNULL(MAX(${rank}), 0), NULL) FROM json_each(?1) AS term) AS score
                FROM source
                WHERE ${where}
            )
            WHERE score IS NOT NULL
        )
        WHERE position = 1
        ORDER BY score, queuedAt DESC, runId DESC, jobId DESC
        LIMIT ${searchLimits[kind]}
    )`;
}

const matched = `hits AS MATERIALIZED (
        SELECT rowid AS id FROM job_search WHERE job_search MATCH ?3
    ), `;

const searchStatement = (folds: number[][], indexed: boolean) => `WITH ${indexed ? matched : ''}eligible AS (
        SELECT jobs.repo_id AS repoId, jobs.run_id AS runId, jobs.job_id AS jobId, jobs.queued_at AS queuedAt,
            repositories.full_name AS repository, COALESCE(${branch}, '') AS branch, COALESCE(${commit}, '') AS sha,
            COALESCE(jobs.workflow_name, '') AS workflow, COALESCE(jobs.name, '') AS name, COALESCE(runs.title, '') AS title,
            COALESCE(runs.actor, '') AS actor, runs.pr_number AS prNumber
        FROM ${indexed ? 'hits CROSS JOIN jobs ON jobs.rowid = hits.id' : 'jobs'}
        ${jobJoins}
        WHERE (jobs.job_id, jobs.attempt) NOT IN (SELECT value ->> 0, value ->> 1 FROM json_each(?2)) AND ${notSkipped}
    ), source AS MATERIALIZED (
        SELECT *, ${textColumns.map((column) => `${folded(column, folds)} AS ${column}Key`).join(', ')}
        FROM eligible
    )
    ${(Object.keys(searchKinds) as SearchKind[]).map(ranked).join(' UNION ALL ')}`;

export function searchSql(terms: ReturnType<typeof searchTerms>, superseded: string) {
    const match = terms
        .filter(({ text }) => [...text].length >= trigram)
        .map(({ text }) => `"${text.replaceAll('"', '""')}"`)
        .join(' AND ');
    const values = [JSON.stringify(terms), superseded, ...(match ? [match] : [])];
    return { statement: searchStatement(caseFolds(terms), Boolean(match)), values };
}

export function searchRecords(sql: SqlStorage, query: string): SearchResults {
    const { statement, values } = searchSql(searchTerms(query), supersededIds(sql));
    const rows = sql.exec(statement, ...values).toArray() as unknown as SearchRow[];
    const states = changeJobs(
        sql,
        '(jobs.repo_id, jobs.run_id) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?))',
        JSON.stringify(rows.map(({ repoId, runId }) => [repoId, runId]))
    );
    const runs = Map.groupBy(states, (job) => `${job.repoId}:${job.runId}`);
    const results = (of: SearchKind) =>
        rows
            .filter(({ kind }) => kind === of)
            .map(({ kind, queuedAt, ...row }): SearchHit => {
                const own = runs.get(`${row.repoId}:${row.runId}`)!;
                const job = own.find(({ jobId }) => jobId === row.jobId)!;
                const jobResult = job.status === 'queued' || job.status === 'waiting' ? 'Queued' : (job.outcome as SearchHit['result']);
                return { ...row, at: new Date(queuedAt).toISOString(), result: kind === 'jobs' ? jobResult : rollup(own) };
            });
    return { pullRequests: results('pullRequests'), runs: results('runs'), jobs: results('jobs'), branches: results('branches') };
}
