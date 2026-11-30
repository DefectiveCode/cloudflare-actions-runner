import type { EmitterWebhookEvent } from '@octokit/webhooks';
import { DurableObject } from 'cloudflare:workers';
import { timingSafeEqual } from 'node:crypto';
import { releaseLimits, type Limits } from '../lib/limits';
import { disconnected, type GitHubClient } from './github';
import type { Env } from './runner';

export const sessionSeconds = 7 * 24 * 60 * 60;

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeLifetimeMs = 24 * 60 * 60 * 1000;
const attemptWindowMs = 15 * 60 * 1000;
const attemptLimit = 5;
const iterations = 100_000;
const profile = '2cpu-linux-x64';
const encoder = new TextEncoder();
const deliveryRetentionMs = 7 * 24 * 60 * 60 * 1000;

type Owner = { hash: ArrayBuffer; salt: ArrayBuffer; iterations: number };

export type SignedIn = { token: string } | { error: 'refused' | 'limited' };

type JobPayload = EmitterWebhookEvent<'workflow_job'>['payload']['workflow_job'];

type RunPayload = EmitterWebhookEvent<'workflow_run'>['payload']['workflow_run'];

export type Repository = Pick<EmitterWebhookEvent<'workflow_job'>['payload']['repository'], 'id' | 'full_name'>;

type Admitted = { name: string; label: string; repository: string; lifetimeMs: number };

export type WorkflowJob = Pick<
    JobPayload,
    'id' | 'run_id' | 'run_attempt' | 'name' | 'labels' | 'html_url' | 'status' | 'conclusion' | 'created_at' | 'completed_at' | 'runner_id'
> & { started_at: string | null };

export type WorkflowRun = Pick<RunPayload, 'id' | 'run_attempt' | 'head_branch' | 'head_sha' | 'event' | 'actor' | 'path' | 'pull_requests'> & {
    display_title?: string;
};

export type QueuedJobs = { repository: Repository; jobs: WorkflowJob[] };

export const installation = (env: Env) => env.COORDINATOR.getByName('installation');

const runnerLabel = (runId: number) => `cloudflare=${runId}/runner=${profile}`;

export const hasRunnerLabel = ({ labels, run_id }: { labels: string[]; run_id: number }) => labels.length === 1 && labels[0] === runnerLabel(run_id);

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
            CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), concurrent INTEGER NOT NULL, unclaimed INTEGER NOT NULL,
                lifetime INTEGER NOT NULL, retries INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS launches (name TEXT PRIMARY KEY NOT NULL, repo_id INTEGER NOT NULL, label TEXT NOT NULL, runner_id INTEGER,
                profile TEXT NOT NULL, launched_at INTEGER NOT NULL, pickup_by INTEGER NOT NULL, stop_by INTEGER NOT NULL,
                claimed_at INTEGER, stop_requested_at INTEGER, stopped_at INTEGER, stop_reason TEXT, cleanup TEXT,
                UNIQUE (repo_id, runner_id));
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
            this.insertJob(
                repository.id,
                job,
                `DO UPDATE SET status = excluded.status, conclusion = excluded.conclusion, started_at = excluded.started_at,
                    completed_at = excluded.completed_at, runner_id = excluded.runner_id
                WHERE instr('waiting queued in_progress completed', excluded.status) > instr('waiting queued in_progress completed', jobs.status)`
            );
            if (job.status === 'in_progress') this.claimLaunch(repository.id, job.runner_id);
        });
        await this.reconcile();
    }

    async recordRun(delivery: string, repositoryId: number, run: WorkflowRun) {
        this.once(delivery, () => this.upsertRun(repositoryId, run));
        await this.reconcile();
    }

    async settings(): Promise<Limits> {
        return this.currentSettings();
    }

    async saveSettings({ concurrent, unclaimed, lifetime, retries }: Limits) {
        this.ctx.storage.sql.exec(
            `INSERT INTO settings (id, concurrent, unclaimed, lifetime, retries) VALUES (1, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET concurrent = excluded.concurrent, unclaimed = excluded.unclaimed, lifetime = excluded.lifetime,
                retries = excluded.retries`,
            concurrent,
            unclaimed,
            lifetime,
            retries
        );
    }

    async backfillQueued(listQueued: () => Promise<QueuedJobs[]>) {
        for (const { repository, jobs } of await listQueued()) {
            for (const job of jobs.filter(hasRunnerLabel)) {
                this.upsertRepository(repository);
                this.insertJob(
                    repository.id,
                    job,
                    "DO UPDATE SET status = excluded.status WHERE jobs.status = 'waiting' AND excluded.status = 'queued'"
                );
            }
        }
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
        const results = await Promise.allSettled(admitted.map((launch) => this.launch(launch)));
        for (const [index, result] of results.entries()) {
            if (result.status === 'rejected') console.error(`Launch ${admitted[index].name} failed`, result.reason);
        }
    }

    protected admit() {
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
                WHERE jobs.status = 'queued' AND jobs.gave_up_at IS NULL
                GROUP BY jobs.repo_id, jobs.label
                ORDER BY MIN(jobs.queued_at)`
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
                    profile,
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

    protected claimLaunch(repositoryId: number, runnerId: number | null) {
        this.ctx.storage.sql.exec(
            'UPDATE launches SET claimed_at = ? WHERE repo_id = ? AND runner_id = ? AND claimed_at IS NULL',
            Date.now(),
            repositoryId,
            runnerId
        );
    }

    protected currentSettings(): Limits {
        return this.ctx.storage.sql.exec<Limits>('SELECT concurrent, unclaimed, lifetime, retries FROM settings').toArray()[0] ?? releaseLimits;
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
