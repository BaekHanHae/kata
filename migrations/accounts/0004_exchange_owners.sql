CREATE TABLE `exchange_mutex` (
	`id` integer PRIMARY KEY NOT NULL,
	`holder` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `exchange_owners` (
	`user_id` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`checkpoint` text NOT NULL,
	`pending` text,
	`restoring` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exchange_owners_address_unique` ON `exchange_owners` (`address`);