CREATE TABLE `app` (
	`id` integer PRIMARY KEY,
	`app_id` integer NOT NULL,
	`slug` text NOT NULL,
	`owner` text NOT NULL,
	`personal` integer DEFAULT false NOT NULL,
	`client_id` text NOT NULL,
	`client_secret` text NOT NULL,
	`private_key` text NOT NULL,
	`webhook_secret` text NOT NULL,
	`installation_id` integer,
	CONSTRAINT "app_check_1" CHECK(id = 1)
);
--> statement-breakpoint
CREATE TABLE `attempts` (
	`key` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `claim` (
	`hash` blob NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `claim_pk` PRIMARY KEY(`hash`)
);
--> statement-breakpoint
CREATE TABLE `deliveries` (
	`id` text NOT NULL,
	`received_at` integer NOT NULL,
	CONSTRAINT `deliveries_pk` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `email_recipients` (
	`user_id` text NOT NULL,
	`address` text NOT NULL,
	`selection` text NOT NULL,
	`verified_at` integer,
	`weekly` integer DEFAULT false NOT NULL,
	`daily` integer DEFAULT false NOT NULL,
	`upgrade` integer DEFAULT true NOT NULL,
	CONSTRAINT `email_recipients_pk` PRIMARY KEY(`user_id`),
	CONSTRAINT `fk_email_recipients_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `email_sends` (
	`type` text NOT NULL,
	`period` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 1 NOT NULL,
	`error` text,
	`claimed_at` integer NOT NULL,
	`retry_at` integer,
	CONSTRAINT `email_sends_pk` PRIMARY KEY(`type`, `period`, `user_id`),
	CONSTRAINT `fk_email_sends_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `github_states` (
	`hash` blob NOT NULL,
	`session_id` text NOT NULL,
	`purpose` text NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `github_states_pk` PRIMARY KEY(`hash`)
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`repo_id` integer NOT NULL,
	`job_id` integer NOT NULL,
	`attempt` integer NOT NULL,
	`run_id` integer NOT NULL,
	`name` text,
	`label` text,
	`html_url` text,
	`status` text,
	`conclusion` text,
	`queued_at` integer,
	`started_at` integer,
	`completed_at` integer,
	`runner_id` integer,
	`queued_since` integer,
	`misses` integer DEFAULT 0 NOT NULL,
	`workflow_name` text,
	`head_branch` text,
	`head_sha` text,
	CONSTRAINT `jobs_pk` PRIMARY KEY(`repo_id`, `job_id`, `attempt`)
);
--> statement-breakpoint
CREATE TABLE `labels` (
	`repo_id` integer NOT NULL,
	`label` text NOT NULL,
	`failures` integer DEFAULT 0 NOT NULL,
	`last_counted_at` integer,
	`next_launch_at` integer,
	CONSTRAINT `labels_pk` PRIMARY KEY(`repo_id`, `label`)
);
--> statement-breakpoint
CREATE TABLE `launches` (
	`name` text NOT NULL,
	`repo_id` integer NOT NULL,
	`label` text NOT NULL,
	`runner_id` integer,
	`profile` text NOT NULL,
	`launched_at` integer NOT NULL,
	`started_at` integer,
	`pickup_by` integer NOT NULL,
	`stop_by` integer NOT NULL,
	`claimed_at` integer,
	`stop_requested_at` integer,
	`stopped_at` integer,
	`stop_reason` text,
	`cleanup` text,
	`retry_at` integer,
	`exited_at` integer,
	`exit_pending` integer,
	`log` text,
	`exit_detail` text,
	CONSTRAINT `launches_pk` PRIMARY KEY(`name`),
	CONSTRAINT `launches_repo_id_runner_id_unique` UNIQUE(`repo_id`,`runner_id`)
);
--> statement-breakpoint
CREATE TABLE `repositories` (
	`repo_id` integer PRIMARY KEY,
	`full_name` text NOT NULL,
	`installed` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reset_versions` (
	`version` text NOT NULL,
	CONSTRAINT `reset_versions_pk` PRIMARY KEY(`version`)
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`repo_id` integer NOT NULL,
	`run_id` integer NOT NULL,
	`attempt` integer NOT NULL,
	`head_branch` text,
	`head_sha` text,
	`event` text,
	`actor` text,
	`title` text,
	`workflow_path` text,
	`pr_number` integer,
	`fork` integer,
	CONSTRAINT `runs_pk` PRIMARY KEY(`repo_id`, `run_id`, `attempt`)
);
--> statement-breakpoint
CREATE TABLE `setup_code` (
	`hash` blob NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `setup_code_pk` PRIMARY KEY(`hash`)
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `account_pk` PRIMARY KEY(`id`),
	CONSTRAINT `fk_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `invite` (
	`github_id` text NOT NULL,
	`login` text NOT NULL,
	`image` text,
	`role` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `invite_pk` PRIMARY KEY(`github_id`)
);
--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text NOT NULL,
	`key` text NOT NULL UNIQUE,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL,
	CONSTRAINT `rate_limit_pk` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text NOT NULL,
	`token` text NOT NULL UNIQUE,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `session_pk` PRIMARY KEY(`id`),
	CONSTRAINT `fk_session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL UNIQUE,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`contact_email` text,
	`timezone` text,
	`role` text DEFAULT 'viewer' NOT NULL,
	`auto_admitted` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `user_pk` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `verification_pk` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `attempts_key_at` ON `attempts` (`key`,`at`);--> statement-breakpoint
CREATE INDEX `attempts_at` ON `attempts` (`at`);--> statement-breakpoint
CREATE INDEX `deliveries_received_at` ON `deliveries` (`received_at`);--> statement-breakpoint
CREATE INDEX `email_sends_status_claimed` ON `email_sends` (`status`,`claimed_at`);--> statement-breakpoint
CREATE INDEX `jobs_queued_at` ON `jobs` (`queued_at`);--> statement-breakpoint
CREATE INDEX `jobs_status_queued_at` ON `jobs` (`status`,`queued_at`);--> statement-breakpoint
CREATE INDEX `jobs_runner` ON `jobs` (`repo_id`,`runner_id`);--> statement-breakpoint
CREATE INDEX `jobs_run` ON `jobs` (`repo_id`,`run_id`);--> statement-breakpoint
CREATE INDEX `jobs_commit` ON `jobs` (`repo_id`,`head_sha`);--> statement-breakpoint
CREATE INDEX `jobs_rerun` ON `jobs` (`repo_id`,`run_id`) WHERE attempt > 1;--> statement-breakpoint
CREATE INDEX `jobs_history` ON `jobs` (`repo_id`,`name`,`status`,`completed_at`);--> statement-breakpoint
CREATE INDEX `launches_stopped_repo_label` ON `launches` (`stopped_at`,`repo_id`,`label`);--> statement-breakpoint
CREATE INDEX `launches_launched_at` ON `launches` (`launched_at`);--> statement-breakpoint
CREATE INDEX `repositories_installed_name` ON `repositories` (`installed`,`full_name`);--> statement-breakpoint
CREATE INDEX `account_user_id` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_user_id` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier` ON `verification` (`identifier`);
--> statement-breakpoint
CREATE VIRTUAL TABLE job_search USING fts5(repository, branch, workflow, name, title, actor, sha, pull, run, job, content='', contentless_delete=1, tokenize='trigram');
--> statement-breakpoint
CREATE VIEW job_search_rows AS
SELECT jobs.rowid AS id, jobs.repo_id, jobs.run_id, jobs.attempt,
    repositories.full_name AS repository,
    COALESCE(runs.head_branch, jobs.head_branch) AS branch,
    jobs.workflow_name AS workflow,
    jobs.name AS name,
    runs.title AS title,
    runs.actor AS actor,
    COALESCE(runs.head_sha, jobs.head_sha) AS sha,
    '#' || runs.pr_number AS pull,
    CAST(jobs.run_id AS TEXT) AS run,
    CAST(jobs.job_id AS TEXT) AS job
FROM jobs
LEFT JOIN repositories ON repositories.repo_id = jobs.repo_id
LEFT JOIN runs ON runs.repo_id = jobs.repo_id AND runs.run_id = jobs.run_id AND runs.attempt = jobs.attempt;
--> statement-breakpoint
CREATE TRIGGER job_search_jobs_insert AFTER INSERT ON jobs
BEGIN
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE id = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_jobs_update AFTER UPDATE OF repo_id, job_id, run_id, attempt, name, workflow_name, head_branch, head_sha ON jobs
WHEN old.repo_id IS NOT new.repo_id OR old.job_id IS NOT new.job_id OR old.run_id IS NOT new.run_id OR old.attempt IS NOT new.attempt OR old.name IS NOT new.name OR old.workflow_name IS NOT new.workflow_name OR old.head_branch IS NOT new.head_branch OR old.head_sha IS NOT new.head_sha
BEGIN
    DELETE FROM job_search WHERE rowid = old.rowid;
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE id = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_jobs_delete AFTER DELETE ON jobs
BEGIN
    DELETE FROM job_search WHERE rowid = old.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_runs_insert AFTER INSERT ON runs
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_runs_update AFTER UPDATE OF head_branch, head_sha, title, actor, pr_number ON runs
WHEN old.head_branch IS NOT new.head_branch OR old.head_sha IS NOT new.head_sha OR old.title IS NOT new.title OR old.actor IS NOT new.actor OR old.pr_number IS NOT new.pr_number
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id AND run_id = new.run_id AND attempt = new.attempt;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_runs_delete AFTER DELETE ON runs
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = old.repo_id AND run_id = old.run_id AND attempt = old.attempt);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = old.repo_id AND run_id = old.run_id AND attempt = old.attempt;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_repositories_insert AFTER INSERT ON repositories
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_repositories_update AFTER UPDATE OF full_name ON repositories
WHEN old.full_name IS NOT new.full_name
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = new.repo_id);
    INSERT INTO job_search (rowid, repository, branch, workflow, name, title, actor, sha, pull, run, job)
    SELECT id, repository, branch, workflow, name, title, actor, sha, pull, run, job FROM job_search_rows WHERE repo_id = new.repo_id;
END;
--> statement-breakpoint
CREATE TRIGGER job_search_repositories_delete AFTER DELETE ON repositories
BEGIN
    DELETE FROM job_search WHERE rowid IN (SELECT id FROM job_search_rows WHERE repo_id = old.repo_id);
END;
