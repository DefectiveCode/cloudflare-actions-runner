ALTER TABLE `repositories` ADD `installed` integer DEFAULT false NOT NULL;
--> statement-breakpoint
DROP INDEX `launches_stopped_at`;
--> statement-breakpoint
CREATE INDEX `attempts_key_at` ON `attempts` (`key`,`at`);
--> statement-breakpoint
CREATE INDEX `attempts_at` ON `attempts` (`at`);
--> statement-breakpoint
CREATE INDEX `email_sends_status_claimed` ON `email_sends` (`status`,`claimed_at`);
--> statement-breakpoint
CREATE INDEX `jobs_queued_at` ON `jobs` (`queued_at`);
--> statement-breakpoint
CREATE INDEX `launches_stopped_repo_label` ON `launches` (`stopped_at`,`repo_id`,`label`);
--> statement-breakpoint
CREATE INDEX `repositories_installed_name` ON `repositories` (`installed`,`full_name`);
