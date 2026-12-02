import { DurableObject } from 'cloudflare:workers';

export class Coordinator extends DurableObject<unknown> {
    constructor(ctx: DurableObjectState, env: unknown) {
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
                runner_id INTEGER, queued_since INTEGER, misses INTEGER NOT NULL DEFAULT 0, workflow_name TEXT, head_branch TEXT, head_sha TEXT,
                PRIMARY KEY (repo_id, job_id, attempt));
            CREATE TABLE IF NOT EXISTS repositories (repo_id INTEGER PRIMARY KEY, full_name TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS launches (name TEXT PRIMARY KEY NOT NULL, repo_id INTEGER NOT NULL, label TEXT NOT NULL, runner_id INTEGER,
                profile TEXT NOT NULL, launched_at INTEGER NOT NULL, pickup_by INTEGER NOT NULL, stop_by INTEGER NOT NULL,
                claimed_at INTEGER, stop_requested_at INTEGER, stopped_at INTEGER, stop_reason TEXT, cleanup TEXT, retry_at INTEGER, exited_at INTEGER, exit_pending INTEGER,
                UNIQUE (repo_id, runner_id));
            CREATE INDEX IF NOT EXISTS jobs_status_queued_at ON jobs (status, queued_at);
            CREATE INDEX IF NOT EXISTS jobs_runner ON jobs (repo_id, runner_id);
            CREATE INDEX IF NOT EXISTS launches_launched_at ON launches (launched_at);
            CREATE INDEX IF NOT EXISTS launches_stopped_at ON launches (stopped_at);
            CREATE TABLE IF NOT EXISTS labels (repo_id INTEGER NOT NULL, label TEXT NOT NULL, failures INTEGER NOT NULL DEFAULT 0,
                last_counted_at INTEGER, next_launch_at INTEGER, PRIMARY KEY (repo_id, label));
            CREATE TABLE IF NOT EXISTS app (id INTEGER PRIMARY KEY CHECK (id = 1), app_id INTEGER NOT NULL, slug TEXT NOT NULL, owner TEXT NOT NULL,
                client_id TEXT NOT NULL, private_key TEXT NOT NULL, webhook_secret TEXT NOT NULL, installation_id INTEGER);
            CREATE TABLE IF NOT EXISTS github_states (hash BLOB PRIMARY KEY, session_id BLOB NOT NULL, purpose TEXT NOT NULL, expires_at INTEGER NOT NULL);
        `);
    }

    async booted() {}
}

export default { fetch: () => new Response(null, { status: 404 }) };
