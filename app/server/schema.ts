import { sql } from 'drizzle-orm';
import { blob, check, index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { defaultSubscriptions, reportTypes } from '../lib/email';
import { user } from './auth-schema';

export const app = sqliteTable(
    'app',
    {
        id: integer().primaryKey(),
        appId: integer('app_id').notNull(),
        slug: text().notNull(),
        owner: text().notNull(),
        personal: integer({ mode: 'boolean' }).default(false).notNull(),
        clientId: text('client_id').notNull(),
        clientSecret: text('client_secret').notNull(),
        privateKey: text('private_key').notNull(),
        webhookSecret: text('webhook_secret').notNull(),
        installationId: integer('installation_id'),
    },
    (table) => [check('app_check_1', sql`id = 1`)]
);

export const attempts = sqliteTable(
    'attempts',
    {
        key: text().notNull(),
        at: integer().notNull(),
    },
    (table) => [index('attempts_key_at').on(table.key, table.at), index('attempts_at').on(table.at)]
);

export const claims = sqliteTable(
    'claim',
    {
        hash: blob({ mode: 'buffer' }).notNull(),
        expiresAt: integer('expires_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.hash], name: 'claim_pk' })]
);

export const deliveries = sqliteTable(
    'deliveries',
    {
        id: text().notNull(),
        receivedAt: integer('received_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.id], name: 'deliveries_pk' }), index('deliveries_received_at').on(table.receivedAt)]
);

export const githubStates = sqliteTable(
    'github_states',
    {
        hash: blob({ mode: 'buffer' }).notNull(),
        sessionId: text('session_id').notNull(),
        purpose: text().notNull(),
        expiresAt: integer('expires_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.hash], name: 'github_states_pk' })]
);

export const jobs = sqliteTable(
    'jobs',
    {
        repoId: integer('repo_id').notNull(),
        jobId: integer('job_id').notNull(),
        attempt: integer().notNull(),
        runId: integer('run_id').notNull(),
        name: text(),
        label: text(),
        htmlUrl: text('html_url'),
        status: text(),
        conclusion: text(),
        queuedAt: integer('queued_at'),
        startedAt: integer('started_at'),
        completedAt: integer('completed_at'),
        runnerId: integer('runner_id'),
        queuedSince: integer('queued_since'),
        misses: integer().default(0).notNull(),
        workflowName: text('workflow_name'),
        headBranch: text('head_branch'),
        headSha: text('head_sha'),
    },
    (table) => [
        index('jobs_queued_at').on(table.queuedAt),
        index('jobs_status_queued_at').on(table.status, table.queuedAt),
        index('jobs_runner').on(table.repoId, table.runnerId),
        index('jobs_run').on(table.repoId, table.runId),
        index('jobs_commit').on(table.repoId, table.headSha),
        index('jobs_rerun')
            .on(table.repoId, table.runId)
            .where(sql`attempt > 1`),
        index('jobs_history').on(table.repoId, table.name, table.status, table.completedAt),
        primaryKey({ columns: [table.repoId, table.jobId, table.attempt], name: 'jobs_pk' }),
    ]
);

export const labels = sqliteTable(
    'labels',
    {
        repoId: integer('repo_id').notNull(),
        label: text().notNull(),
        failures: integer().default(0).notNull(),
        lastCountedAt: integer('last_counted_at'),
        nextLaunchAt: integer('next_launch_at'),
    },
    (table) => [primaryKey({ columns: [table.repoId, table.label], name: 'labels_pk' })]
);

export const launches = sqliteTable(
    'launches',
    {
        name: text().notNull(),
        repoId: integer('repo_id').notNull(),
        label: text().notNull(),
        runnerId: integer('runner_id'),
        profile: text().notNull(),
        launchedAt: integer('launched_at').notNull(),
        startedAt: integer('started_at'),
        pickupBy: integer('pickup_by').notNull(),
        stopBy: integer('stop_by').notNull(),
        claimedAt: integer('claimed_at'),
        stopRequestedAt: integer('stop_requested_at'),
        stoppedAt: integer('stopped_at'),
        stopReason: text('stop_reason'),
        cleanup: text(),
        retryAt: integer('retry_at'),
        exitedAt: integer('exited_at'),
        exitPending: integer('exit_pending'),
        log: text(),
        exitDetail: text('exit_detail'),
    },
    (table) => [
        primaryKey({ columns: [table.name], name: 'launches_pk' }),
        unique().on(table.repoId, table.runnerId),
        index('launches_stopped_repo_label').on(table.stoppedAt, table.repoId, table.label),
        index('launches_launched_at').on(table.launchedAt),
    ]
);

export const repositories = sqliteTable(
    'repositories',
    {
        repoId: integer('repo_id').primaryKey(),
        fullName: text('full_name').notNull(),
        installed: integer({ mode: 'boolean' }).default(false).notNull(),
    },
    (table) => [index('repositories_installed_name').on(table.installed, table.fullName)]
);

export const resetVersions = sqliteTable(
    'reset_versions',
    {
        version: text().notNull(),
    },
    (table) => [primaryKey({ columns: [table.version], name: 'reset_versions_pk' })]
);

export const runs = sqliteTable(
    'runs',
    {
        repoId: integer('repo_id').notNull(),
        runId: integer('run_id').notNull(),
        attempt: integer().notNull(),
        headBranch: text('head_branch'),
        headSha: text('head_sha'),
        event: text(),
        actor: text(),
        title: text(),
        workflowPath: text('workflow_path'),
        prNumber: integer('pr_number'),
        fork: integer({ mode: 'boolean' }),
    },
    (table) => [primaryKey({ columns: [table.repoId, table.runId, table.attempt], name: 'runs_pk' })]
);

export const setupCode = sqliteTable(
    'setup_code',
    {
        hash: blob({ mode: 'buffer' }).notNull(),
        expiresAt: integer('expires_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.hash], name: 'setup_code_pk' })]
);

const recipient = () =>
    text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' });

export const emailRecipients = sqliteTable(
    'email_recipients',
    {
        userId: recipient(),
        address: text().notNull(),
        selection: text().notNull(),
        verifiedAt: integer('verified_at'),
        weekly: integer({ mode: 'boolean' }).default(defaultSubscriptions.weekly).notNull(),
        daily: integer({ mode: 'boolean' }).default(defaultSubscriptions.daily).notNull(),
        upgrade: integer({ mode: 'boolean' }).default(defaultSubscriptions.upgrade).notNull(),
    },
    (table) => [primaryKey({ columns: [table.userId], name: 'email_recipients_pk' })]
);

export const emailSends = sqliteTable(
    'email_sends',
    {
        type: text({ enum: reportTypes }).notNull(),
        period: text().notNull(),
        userId: recipient(),
        status: text({ enum: ['sending', 'sent', 'failed', 'unprepared', 'skipped'] }).notNull(),
        attempts: integer().default(1).notNull(),
        error: text(),
        claimedAt: integer('claimed_at').notNull(),
        retryAt: integer('retry_at'),
    },
    (table) => [
        primaryKey({ columns: [table.type, table.period, table.userId], name: 'email_sends_pk' }),
        index('email_sends_status_claimed').on(table.status, table.claimedAt),
    ]
);
