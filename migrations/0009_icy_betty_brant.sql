CREATE TABLE `outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_todo_labels` (
	`todo_id` text NOT NULL,
	`label_id` text NOT NULL,
	PRIMARY KEY(`todo_id`, `label_id`),
	FOREIGN KEY (`todo_id`) REFERENCES `todos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_todo_labels`("todo_id", "label_id") SELECT "todo_id", "label_id" FROM `todo_labels` ORDER BY rowid;--> statement-breakpoint
DROP TABLE `todo_labels`;--> statement-breakpoint
ALTER TABLE `__new_todo_labels` RENAME TO `todo_labels`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `todo_labels_label_idx` ON `todo_labels` (`label_id`);