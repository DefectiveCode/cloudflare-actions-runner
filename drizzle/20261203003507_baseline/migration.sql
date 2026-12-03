CREATE TABLE `app` (
	`id` integer PRIMARY KEY,
	`app_id` integer NOT NULL,
	`slug` text NOT NULL,
	`owner` text NOT NULL,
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
	CONSTRAINT `launches_pk` PRIMARY KEY(`name`),
	CONSTRAINT `launches_repo_id_runner_id_unique` UNIQUE(`repo_id`,`runner_id`)
);
--> statement-breakpoint
CREATE TABLE `repositories` (
	`repo_id` integer PRIMARY KEY,
	`full_name` text NOT NULL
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
	`role` text DEFAULT 'viewer' NOT NULL,
	`last_seen_at` integer,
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
CREATE INDEX `deliveries_received_at` ON `deliveries` (`received_at`);--> statement-breakpoint
CREATE INDEX `jobs_status_queued_at` ON `jobs` (`status`,`queued_at`);--> statement-breakpoint
CREATE INDEX `jobs_runner` ON `jobs` (`repo_id`,`runner_id`);--> statement-breakpoint
CREATE INDEX `jobs_history` ON `jobs` (`repo_id`,`name`,`status`,`completed_at`);--> statement-breakpoint
CREATE INDEX `launches_stopped_at` ON `launches` (`stopped_at`);--> statement-breakpoint
CREATE INDEX `launches_launched_at` ON `launches` (`launched_at`);--> statement-breakpoint
CREATE INDEX `account_user_id` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_user_id` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier` ON `verification` (`identifier`);