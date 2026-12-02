-- Current sql file was generated after introspecting the database
-- If you want to run this migration please uncomment this code before executing migrations
/*
CREATE TABLE `app` (
	`id` integer,
	`app_id` integer NOT NULL,
	`slug` text NOT NULL,
	`owner` text NOT NULL,
	`client_id` text NOT NULL,
	`private_key` text NOT NULL,
	`webhook_secret` text NOT NULL,
	`installation_id` integer,
	CONSTRAINT `app_pk` PRIMARY KEY(`id`),
	CONSTRAINT "app_check_1" CHECK(id = 1)
);
--> statement-breakpoint
CREATE TABLE `attempts` (
	`key` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliveries` (
	`id` text NOT NULL,
	`received_at` integer NOT NULL,
	CONSTRAINT `deliveries_pk` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `github_states` (
	`hash` blob,
	`session_id` blob NOT NULL,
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
	CONSTRAINT `launches_pk` PRIMARY KEY(`name`)
);
--> statement-breakpoint
CREATE TABLE `owner` (
	`id` integer,
	`hash` blob NOT NULL,
	`salt` blob NOT NULL,
	`iterations` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `owner_pk` PRIMARY KEY(`id`),
	CONSTRAINT "owner_check_2" CHECK(id = 1)
);
--> statement-breakpoint
CREATE TABLE `repositories` (
	`repo_id` integer,
	`full_name` text NOT NULL,
	CONSTRAINT `repositories_pk` PRIMARY KEY(`repo_id`)
);
--> statement-breakpoint
CREATE TABLE `reset_versions` (
	`version` text,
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
	CONSTRAINT `runs_pk` PRIMARY KEY(`repo_id`, `run_id`, `attempt`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` blob,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `sessions_pk` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `setup_code` (
	`hash` blob,
	`expires_at` integer NOT NULL,
	CONSTRAINT `setup_code_pk` PRIMARY KEY(`hash`)
);
--> statement-breakpoint
CREATE INDEX `deliveries_received_at` ON `deliveries` (`received_at`);--> statement-breakpoint
CREATE INDEX `jobs_status_queued_at` ON `jobs` (`status`,`queued_at`);--> statement-breakpoint
CREATE INDEX `jobs_runner` ON `jobs` (`repo_id`,`runner_id`);--> statement-breakpoint
CREATE INDEX `launches_stopped_at` ON `launches` (`stopped_at`);--> statement-breakpoint
CREATE INDEX `launches_launched_at` ON `launches` (`launched_at`);
*/