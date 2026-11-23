CREATE TABLE `cells` (
	`user_id` text PRIMARY KEY NOT NULL,
	`cell_db_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cells_cell_db_id_unique` ON `cells` (`cell_db_id`);