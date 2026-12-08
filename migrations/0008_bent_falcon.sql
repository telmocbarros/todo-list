CREATE TABLE `todo_events` (
	`position` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`todo_id` text NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `todo_events_id_unique` ON `todo_events` (`id`);--> statement-breakpoint
CREATE INDEX `todo_events_user_todo_idx` ON `todo_events` (`user_id`,`todo_id`,`position`);