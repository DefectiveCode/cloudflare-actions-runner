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
CREATE INDEX `jobs_commit` ON `jobs` (`repo_id`,`head_sha`);