import type { EmitterWebhookEvent } from '@octokit/webhooks';
import { DurableObject } from 'cloudflare:workers';
import { timingSafeEqual } from 'node:crypto';
import { runnerLabel, runnerProfile, type StopReason } from '../lib/cloudflare';
import { limitsSchema, releaseLimits, type Limits } from '../lib/limits';
import { disconnected, type GitHubClient } from './github';
import type { Env } from './runner';

export const sessionSeconds = 7 * 24 * 60 * 60;

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeLifetimeMs = 24 * 60 * 60 * 1000;
const attemptWindowMs = 15 * 60 * 1000;
const attemptLimit = 5;
const iterations = 100_000;
const encoder = new TextEncoder();
const deliveryRetentionMs = 7 * 24 * 60 * 60 * 1000;
const tickMs = 5 * 60 * 1000;
const retryDelayMs = 30 * 1000;
const advanceJob = `DO UPDATE SET status = excluded.status, conclusion = excluded.conclusion, started_at = excluded.started_at,
    completed_at = excluded.completed_at, runner_id = excluded.runner_id
WHERE instr('waiting queued in_progress completed', excluded.status) > instr('waiting queued in_progress completed', jobs.status)`;
const backoffUntil = `(SELECT COALESCE(MAX(stopped_at), 0) FROM launches
    WHERE launches.repo_id = jobs.repo_id AND launches.label = jobs.label AND stop_reason IN ('failed_to_start', 'unclaimed_timeout')
) + ${retryDelayMs} * MAX(jobs.launch_failures)`;

type Owner = { hash: ArrayBuffer; salt: ArrayBuffer; iterations: number };

export type SignedIn = { token: string } | { error: 'refused' | 'limited' };

type JobPayload = EmitterWebhookEvent<'workflow_job'>['payload']['workflow_job'];

type RunPayload = EmitterWebhookEvent<'workflow_run'>['payload']['workflow_run'];

export type Repository = Pick<EmitterWebhookEvent<'workflow_job'>['payload']['repository'], 'id' | 'full_name'>;

type Admitted = { name: string; label: string; repository: string; lifetimeMs: number };

type PendingCharge = { name: string; repo_id: number; label: string; repository: string };

type LiveLaunch = {
    name: string;
    runner_id: number | null;
    claimed_at: number | null;
    pickup_by: number;
    stop_by: number;
    stop_requested_at: number | null;
};

export type WorkflowJob = Pick<
    JobPayload,
    'id' | 'run_id' | 'run_attempt' | 'name' | 'labels' | 'html_url' | 'status' | 'conclusion' | 'created_at' | 'completed_at' | 'runner_id'
> & { started_at: string | null };

export type WorkflowRun = Pick<RunPayload, 'id' | 'run_attempt' | 'head_branch' | 'head_sha' | 'event' | 'actor' | 'path' | 'pull_requests'> & {
    display_title?: string;
};

export type QueuedJobs = { repository: Repository; jobs: WorkflowJob[] };

export const installation = (env: Env) => env.COORDINATOR.getByName('installation');

export const hasRunnerLabel = ({ labels, run_id }: { labels: string[]; run_id: number }) => labels.length === 1 && labels[0] === runnerLabel(run_id);

async function settle(work: Promise<unknown>[]) {
    for (const result of await Promise.allSettled(work)) {
        if (result.status === 'rejected') console.error(result.reason);
    }
}

const digest = (value: string) => crypto.subtle.digest('SHA-256', encoder.encode(value));

async function derive(password: string, salt: BufferSource, rounds: number) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256);
}

function createSetupCode() {
    const characters = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => codeAlphabet[byte % codeAlphabet.length]).join('');
    return characters.match(/.{4}/g)!.join('-');
}

export class Coordinator extends DurableObject<Env> {
    protected issuedUntil = 0;
    protected github: GitHubClient = disconnected;
    protected launching = new Set<string>();

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        ctx.storage.sql.exec(`
            CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), hash BLOB NOT NULL, salt BLOB NOT NULL, iterations INTEGER NOT NULL, created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS setup_code (hash BLOB PRIMARY KEY, expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (id BLOB PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS reset_versions (version TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY NOT NULL, received_at INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS deliveries_received_at ON deliveries (received_at);
            CREATE TABLE IF NOT EXISTS runs (repo_id INTEGER NOT NULL, run_id INTEGER NOT NULL, attempt INTEGER NOT NULL, head_branch TEXT, head_sha TEXT,
                event TEXT, actor TEXT, title TEXT, workflow_path TEXT, pr_number INTEGER,
                PRIMARY KEY (repo_id, run_id, attempt));
            CREATE TABLE IF NOT EXISTS jobs (repo_id INTEGER NOT NULL, job_id INTEGER NOT NULL, attempt INTEGER NOT NULL, run_id INTEGER NOT NULL, name TEXT, label TEXT,
                html_url TEXT, status TEXT, conclusion TEXT, queued_at INTEGER, started_at INTEGER, completed_at INTEGER,
                runner_id INTEGER, launch_failures INTEGER NOT NULL DEFAULT 0, gave_up_at INTEGER,
                PRIMARY KEY (repo_id, job_id, attempt));
            CREATE TABLE IF NOT EXISTS repositories (repo_id INTEGER PRIMARY KEY, full_name TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS launches (name TEXT PRIMARY KEY NOT NULL, repo_id INTEGER NOT NULL, label TEXT NOT NULL, runner_id INTEGER,
                profile TEXT NOT NULL, launched_at INTEGER NOT NULL, pickup_by INTEGER NOT NULL, stop_by INTEGER NOT NULL,
                claimed_at INTEGER, stop_requested_at INTEGER, stopped_at INTEGER, stop_reason TEXT, cleanup TEXT,
                UNIQUE (repo_id, runner_id));
            CREATE TABLE IF NOT EXISTS pending_charges (name TEXT PRIMARY KEY NOT NULL);
        `);
        if (env.RESET_OWNER === 'true') this.resetOwner(env.CF_VERSION_METADATA.id);
    }

    async webhookSecret() {
        return this.env.WEBHOOK_SECRET;
    }

    async recordJob(delivery: string, repository: Repository, job: WorkflowJob) {
        if (!hasRunnerLabel(job)) return;
        this.once(delivery, () => {
            this.upsertRepository(repository);
            this.applyJob(repository.id, job);
        });
        await this.reconcile();
    }

    async recordRun(delivery: string, repository: Repository, run: WorkflowRun) {
        this.once(delivery, () => {
            this.upsertRepository(repository);
            this.upsertRun(repository.id, run);
        });
        await this.reconcile();
    }

    async settings(): Promise<Limits> {
        return this.currentSettings();
    }

    async saveSettings(limits: Limits) {
        this.ctx.storage.kv.put('settings', limitsSchema.parse(limits));
        await this.reconcile();
    }

    async backfillQueued(listQueued: () => Promise<QueuedJobs[]>) {
        for (const { repository, jobs } of await listQueued()) {
            this.upsertRepository(repository);
            for (const job of jobs.filter(hasRunnerLabel)) {
                this.insertJob(
                    repository.id,
                    job,
                    "DO UPDATE SET status = excluded.status WHERE jobs.status = 'waiting' AND excluded.status = 'queued'"
                );
            }
        }
        await this.reconcile();
    }

    async exited(name: string) {
        if (await this.terminate(name)) await this.reconcile();
    }

    async alarm() {
        const storage = this.ctx.storage;
        await storage.setAlarm(Date.now() + retryDelayMs);
        storage.kv.delete('retry_at');
        await this.expire();
        await this.chargeFailures();
        await this.cleanup();
        const now = Date.now();
        if (this.ctx.storage.kv.get<number>('tick_at')! <= now) {
            this.ctx.storage.kv.put('tick_at', now + tickMs);
            await this.backfillQueued(() => this.github.queuedJobs()).catch((error) => console.error('Backfill skipped', error));
        }
        await this.reconcile();
    }

    async issueSetupCode() {
        const claimed = Boolean(this.owner());
        const now = Date.now();
        if (claimed || this.issuedUntil > now) return { claimed, code: null };
        this.issuedUntil = now + codeLifetimeMs;
        return { claimed, code: await this.storeSetupCode() };
    }

    async requestSetupCode(client: string): Promise<{ code: string } | { error: 'refused' | 'limited' }> {
        if (this.owner()) return { error: 'refused' };
        if (!this.attempt(`code:${client}`)) return { error: 'limited' };
        return { code: await this.storeSetupCode() };
    }

    async claim(code: string, password: string, client: string): Promise<SignedIn> {
        const key = `claim:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const submitted = await digest(code.toUpperCase());
        const matches = () =>
            this.ctx.storage.sql
                .exec<{ hash: ArrayBuffer }>('SELECT hash FROM setup_code WHERE expires_at > ?', Date.now())
                .toArray()
                .some((row) => timingSafeEqual(new Uint8Array(row.hash), new Uint8Array(submitted)));
        if (!matches()) return { error: 'refused' };

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await derive(password, salt, iterations);
        const claimed = this.ctx.storage.transactionSync(() => {
            if (this.owner() || !matches()) return false;
            this.ctx.storage.sql.exec(
                'INSERT INTO owner (id, hash, salt, iterations, created_at) VALUES (1, ?, ?, ?, ?)',
                hash,
                salt,
                iterations,
                Date.now()
            );
            this.ctx.storage.sql.exec('DELETE FROM setup_code');
            this.ctx.storage.sql.exec('DELETE FROM attempts WHERE key = ?', key);
            return true;
        });
        if (!claimed) return { error: 'refused' };
        return this.createSession();
    }

    async signIn(password: string, client: string): Promise<SignedIn> {
        const key = `sign-in:${client}`;
        if (!this.attempt(key)) return { error: 'limited' };
        const owner = this.owner();
        if (!owner || !timingSafeEqual(new Uint8Array(owner.hash), new Uint8Array(await derive(password, owner.salt, owner.iterations))))
            return { error: 'refused' };
        this.ctx.storage.sql.exec('DELETE FROM attempts WHERE key = ?', key);
        return this.createSession();
    }

    async session(token: string) {
        const id = await digest(token);
        return this.ctx.storage.sql.exec('SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?', id, Date.now()).toArray().length > 0;
    }

    async signOut(token: string) {
        this.ctx.storage.sql.exec('DELETE FROM sessions WHERE id = ?', await digest(token));
    }

    protected async reconcile() {
        const admitted = this.ctx.storage.transactionSync(() => this.admit());
        for (const { name } of admitted) this.launching.add(name);
        await this.arm();
        await settle(
            admitted.map((launch) =>
                this.launch(launch)
                    .finally(() => this.launching.delete(launch.name))
                    .catch(async (error) => {
                        console.error(`Launch ${launch.name} failed`, error);
                        await this.terminate(launch.name);
                    })
            )
        );
        await this.arm();
    }

    protected async arm() {
        const { kv, sql } = this.ctx.storage;
        const now = Date.now();
        const tickAt = kv.get<number>('tick_at') ?? now + tickMs;
        kv.put('tick_at', tickAt);
        const deadlines = sql
            .exec<LiveLaunch>('SELECT claimed_at, pickup_by, stop_by, stop_requested_at FROM launches WHERE stopped_at IS NULL')
            .toArray()
            .flatMap(({ stop_requested_at, claimed_at, pickup_by, stop_by }) => {
                if (stop_requested_at !== null) return [now];
                return claimed_at === null ? [pickup_by, stop_by] : [stop_by];
            });
        const uncharged = this.github.connected && sql.exec('SELECT 1 FROM pending_charges').toArray().length > 0;
        const backoffs = sql
            .exec<{ at: number }>(`SELECT ${backoffUntil} AS at FROM jobs WHERE status = 'queued' AND gave_up_at IS NULL GROUP BY repo_id, label`)
            .toArray()
            .map(({ at }) => at)
            .filter((at) => at > now);
        const upcoming = [tickAt, ...backoffs, ...deadlines.filter((deadline) => deadline > now)];
        if (uncharged || deadlines.some((deadline) => deadline <= now)) {
            const retryAt = kv.get<number>('retry_at') ?? now + retryDelayMs;
            kv.put('retry_at', retryAt);
            upcoming.push(retryAt);
        } else {
            kv.delete('retry_at');
        }
        await this.ctx.storage.setAlarm(Math.min(...upcoming));
    }

    protected async expire() {
        const live = this.ctx.storage.sql
            .exec<LiveLaunch>('SELECT name, runner_id, claimed_at, pickup_by, stop_by, stop_requested_at FROM launches WHERE stopped_at IS NULL')
            .toArray();
        await settle(live.map((launch) => this.enforce(launch)));
    }

    protected async enforce({ name, runner_id, claimed_at, pickup_by, stop_by, stop_requested_at }: LiveLaunch) {
        if (stop_requested_at !== null || (!this.launching.has(name) && (runner_id === null || !(await this.running(name))))) {
            await this.terminate(name);
            return;
        }
        const now = Date.now();
        if (claimed_at === null && runner_id !== null && now >= pickup_by && this.unclaimed(name)) {
            const removed = await this.deregister(name).then(
                () => true,
                (error) => console.error(`Runner ${name} was not removed`, error)
            );
            if (removed && (await this.terminate(name, 'unclaimed_timeout'))) return;
        }
        if (now >= stop_by) await this.terminate(name, 'lifetime_limit');
    }

    protected running(name: string) {
        return this.env.RUNNER.getByName(name)
            .isRunning()
            .then(
                (running) => running,
                (error) => {
                    console.error(`Runner ${name} could not be probed`, error);
                    return true;
                }
            );
    }

    protected unclaimed(name: string) {
        return (
            this.ctx.storage.sql.exec('SELECT 1 FROM launches WHERE name = ? AND claimed_at IS NULL AND stopped_at IS NULL', name).toArray().length >
            0
        );
    }

    protected async terminate(name: string, reason: StopReason | null = null) {
        const sql = this.ctx.storage.sql;
        const requested = sql
            .exec(
                `UPDATE launches SET stop_requested_at = COALESCE(stop_requested_at, ?), stop_reason = COALESCE(stop_reason, ?)
                WHERE name = ? AND stopped_at IS NULL AND (claimed_at IS NULL OR ? IS NOT 'unclaimed_timeout') RETURNING name`,
                Date.now(),
                reason,
                name,
                reason
            )
            .toArray();
        if (!requested.length) return false;
        await this.env.RUNNER.getByName(name).stop();

        const stopped = this.ctx.storage.transactionSync(() => {
            const [launch] = sql
                .exec<{ claimed_at: number | null; stop_reason: StopReason }>(
                    `UPDATE launches SET stopped_at = ?, stop_reason = COALESCE(stop_reason, CASE
                        WHEN claimed_at IS NULL THEN 'failed_to_start'
                        WHEN EXISTS (SELECT 1 FROM jobs WHERE jobs.repo_id = launches.repo_id AND jobs.runner_id = launches.runner_id AND status = 'completed')
                            THEN 'completed'
                        ELSE 'lost'
                    END)
                    WHERE name = ? AND stopped_at IS NULL RETURNING claimed_at, stop_reason`,
                    Date.now(),
                    name
                )
                .toArray();
            if (launch?.claimed_at === null && (launch.stop_reason === 'failed_to_start' || launch.stop_reason === 'unclaimed_timeout')) {
                sql.exec('INSERT INTO pending_charges (name) VALUES (?)', name);
            }
            return Boolean(launch);
        });
        if (!stopped) return false;
        await this.chargeFailures();
        await this.cleanup();
        return true;
    }

    protected async chargeFailures() {
        if (!this.github.connected) return;
        const pending = this.ctx.storage.sql
            .exec<PendingCharge>(
                `SELECT launches.name, launches.repo_id, label, full_name AS repository
                FROM pending_charges
                JOIN launches ON launches.name = pending_charges.name
                JOIN repositories ON repositories.repo_id = launches.repo_id
                ORDER BY stopped_at`
            )
            .toArray();
        for (const charge of pending) {
            await this.chargeFailure(charge).catch((error) => console.error(`Launch ${charge.name} was not charged`, error));
        }
    }

    protected async chargeFailure({ name, repo_id, label, repository }: PendingCharge) {
        const { sql } = this.ctx.storage;
        const [owner, repo] = repository.split('/');
        const queued = sql
            .exec<{ job_id: number }>(
                `SELECT job_id FROM jobs WHERE repo_id = ? AND label = ? AND status = 'queued' AND gave_up_at IS NULL ORDER BY queued_at, job_id`,
                repo_id,
                label
            )
            .toArray();
        const jobs = await Promise.all(queued.map(({ job_id }) => this.github.job({ owner, repo, jobId: job_id })));
        this.ctx.storage.transactionSync(() => {
            for (const job of jobs) this.applyJob(repo_id, job);
            if (!sql.exec('SELECT 1 FROM pending_charges WHERE name = ?', name).toArray().length) return;
            for (const job of jobs.filter(({ status }) => status === 'queued')) {
                const charged = sql.exec(
                    `UPDATE jobs SET launch_failures = launch_failures + 1, gave_up_at = CASE WHEN launch_failures >= ? THEN ? END
                    WHERE repo_id = ? AND job_id = ? AND attempt = ? AND status = 'queued' AND gave_up_at IS NULL RETURNING job_id`,
                    this.currentSettings().retries,
                    Date.now(),
                    repo_id,
                    job.id,
                    job.run_attempt
                );
                if (charged.toArray().length) break;
            }
            sql.exec('DELETE FROM pending_charges WHERE name = ?', name);
        });
    }

    protected async cleanup() {
        const stopped = this.ctx.storage.sql
            .exec<{ name: string }>(
                "SELECT name FROM launches WHERE stopped_at IS NOT NULL AND cleanup IS NULL AND runner_id IS NOT NULL AND stop_reason != 'completed'"
            )
            .toArray();
        await settle(stopped.map(({ name }) => this.deregister(name)));
    }

    protected async deregister(name: string) {
        const sql = this.ctx.storage.sql;
        const { runner_id, repository } = sql
            .exec<{ runner_id: number; repository: string }>(
                `SELECT runner_id, full_name AS repository FROM launches JOIN repositories ON repositories.repo_id = launches.repo_id
                WHERE name = ?`,
                name
            )
            .one();
        const [owner, repo] = repository.split('/');
        await this.github.deleteRunner({ owner, repo, runnerId: runner_id });
        sql.exec("UPDATE launches SET cleanup = 'removed' WHERE name = ?", name);
    }

    protected admit() {
        if (!this.github.connected) return [];
        const sql = this.ctx.storage.sql;
        const { concurrent, unclaimed, lifetime } = this.currentSettings();
        let free = concurrent - sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM launches WHERE stopped_at IS NULL').one().total;
        const labels = sql
            .exec<{ repo_id: number; label: string; repository: string; wanted: number }>(
                `SELECT jobs.repo_id, jobs.label, repositories.full_name AS repository, COUNT(*) - (
                    SELECT COUNT(*) FROM launches
                    WHERE launches.repo_id = jobs.repo_id AND launches.label = jobs.label AND claimed_at IS NULL AND stopped_at IS NULL
                ) AS wanted
                FROM jobs JOIN repositories ON repositories.repo_id = jobs.repo_id
                WHERE jobs.status = 'queued' AND jobs.gave_up_at IS NULL AND NOT EXISTS (
                    SELECT 1 FROM pending_charges JOIN launches ON launches.name = pending_charges.name
                    WHERE launches.repo_id = jobs.repo_id AND launches.label = jobs.label
                )
                GROUP BY jobs.repo_id, jobs.label
                HAVING ${backoffUntil} <= ?
                ORDER BY MIN(jobs.queued_at)`,
                Date.now()
            )
            .toArray();
        const admitted: Admitted[] = [];
        const now = Date.now();
        const lifetimeMs = lifetime * 60_000;
        for (const { repo_id, label, repository, wanted } of labels) {
            for (let count = Math.min(wanted, free); count > 0; count--, free--) {
                const name = `runner-${crypto.randomUUID()}`;
                sql.exec(
                    'INSERT INTO launches (name, repo_id, label, profile, launched_at, pickup_by, stop_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    name,
                    repo_id,
                    label,
                    runnerProfile,
                    now,
                    now + unclaimed * 60_000,
                    now + lifetimeMs
                );
                admitted.push({ name, label, repository, lifetimeMs });
            }
        }
        return admitted;
    }

    protected async launch({ name, label, repository, lifetimeMs }: Admitted) {
        const [owner, repo] = repository.split('/');
        const { runnerId, encodedJitConfig } = await this.github.jitConfig({ owner, repo, name, labels: [label] });
        this.ctx.storage.sql.exec('UPDATE launches SET runner_id = ? WHERE name = ?', runnerId, name);
        await this.env.RUNNER.getByName(name).start(encodedJitConfig, lifetimeMs);
    }

    protected applyJob(repositoryId: number, job: WorkflowJob) {
        this.insertJob(repositoryId, job, advanceJob);
        if (job.status === 'in_progress' || job.status === 'completed') this.claimLaunch(repositoryId, job);
    }

    protected claimLaunch(repositoryId: number, { runner_id, completed_at }: WorkflowJob) {
        this.ctx.storage.sql.exec(
            `UPDATE launches SET claimed_at = COALESCE(claimed_at, ?),
                stop_reason = CASE
                    WHEN stop_reason IN ('lost', 'failed_to_start', 'unclaimed_timeout') AND stopped_at >= ? THEN 'completed'
                    ELSE stop_reason
                END
            WHERE repo_id = ? AND runner_id = ?`,
            Date.now(),
            completed_at && Date.parse(completed_at),
            repositoryId,
            runner_id
        );
        this.ctx.storage.sql.exec(
            'DELETE FROM pending_charges WHERE name IN (SELECT name FROM launches WHERE repo_id = ? AND runner_id = ?)',
            repositoryId,
            runner_id
        );
    }

    protected currentSettings(): Limits {
        return this.ctx.storage.kv.get<Limits>('settings') ?? releaseLimits;
    }

    protected upsertRepository({ id, full_name }: Repository) {
        this.ctx.storage.sql.exec(
            'INSERT INTO repositories (repo_id, full_name) VALUES (?, ?) ON CONFLICT (repo_id) DO UPDATE SET full_name = excluded.full_name',
            id,
            full_name
        );
    }

    protected once(delivery: string, write: () => void) {
        const storage = this.ctx.storage;
        storage.transactionSync(() => {
            const now = Date.now();
            const recorded = storage.sql.exec(
                'INSERT INTO deliveries (id, received_at) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id',
                delivery,
                now
            );
            if (!recorded.toArray().length) return;
            storage.sql.exec(
                'DELETE FROM deliveries WHERE id IN (SELECT id FROM deliveries WHERE received_at <= ? LIMIT 500)',
                now - deliveryRetentionMs
            );
            write();
        });
    }

    protected insertJob(repositoryId: number, job: WorkflowJob, onConflict: string) {
        const pending = job.status === 'queued' || job.status === 'waiting';
        this.ctx.storage.sql.exec(
            `INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, label, html_url, status, conclusion, queued_at, started_at, completed_at, runner_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (repo_id, job_id, attempt) ${onConflict}`,
            repositoryId,
            job.id,
            job.run_attempt,
            job.run_id,
            job.name,
            runnerLabel(job.run_id),
            job.html_url,
            job.status,
            job.conclusion,
            Date.parse(job.created_at),
            pending ? null : job.started_at && Date.parse(job.started_at),
            job.completed_at && Date.parse(job.completed_at),
            job.runner_id
        );
    }

    protected upsertRun(repositoryId: number, run: WorkflowRun) {
        this.ctx.storage.sql.exec(
            `INSERT INTO runs (repo_id, run_id, attempt, head_branch, head_sha, event, actor, title, workflow_path, pr_number)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (repo_id, run_id, attempt) DO UPDATE SET title = COALESCE(excluded.title, runs.title), pr_number = COALESCE(excluded.pr_number, runs.pr_number)`,
            repositoryId,
            run.id,
            run.run_attempt,
            run.head_branch,
            run.head_sha,
            run.event,
            run.actor?.login ?? null,
            run.display_title ?? null,
            run.path,
            run.pull_requests[0]?.number ?? null
        );
    }

    protected async storeSetupCode() {
        const code = createSetupCode();
        const hash = await digest(code);
        const now = Date.now();
        this.ctx.storage.sql.exec('DELETE FROM setup_code WHERE expires_at <= ?', now);
        this.ctx.storage.sql.exec('INSERT INTO setup_code (hash, expires_at) VALUES (?, ?)', hash, now + codeLifetimeMs);
        return code;
    }

    protected owner() {
        return this.ctx.storage.sql.exec<Owner>('SELECT hash, salt, iterations FROM owner').toArray()[0];
    }

    protected attempt(key: string) {
        const now = Date.now();
        const sql = this.ctx.storage.sql;
        sql.exec('DELETE FROM attempts WHERE at <= ?', now - attemptWindowMs);
        if (sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM attempts WHERE key = ?', key).one().total >= attemptLimit) return false;
        sql.exec('INSERT INTO attempts (key, at) VALUES (?, ?)', key, now);
        return true;
    }

    protected async createSession() {
        const token = crypto.getRandomValues(new Uint8Array(32)).toHex();
        const id = await digest(token);
        const now = Date.now();
        this.ctx.storage.sql.exec('DELETE FROM sessions WHERE expires_at <= ?', now);
        this.ctx.storage.sql.exec('INSERT INTO sessions (id, created_at, expires_at) VALUES (?, ?, ?)', id, now, now + sessionSeconds * 1000);
        return { token };
    }

    protected resetOwner(version: string) {
        const storage = this.ctx.storage;
        storage.transactionSync(() => {
            const recorded = storage.sql.exec('INSERT INTO reset_versions (version) VALUES (?) ON CONFLICT DO NOTHING RETURNING version', version);
            if (!recorded.toArray().length) return;
            for (const table of ['owner', 'setup_code', 'sessions', 'attempts']) storage.sql.exec(`DELETE FROM ${table}`);
        });
    }
}
