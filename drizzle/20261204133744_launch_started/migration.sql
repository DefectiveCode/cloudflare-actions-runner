ALTER TABLE `launches` ADD `started_at` integer;--> statement-breakpoint
UPDATE `launches` SET `started_at` = `launched_at` WHERE `runner_id` IS NOT NULL;
