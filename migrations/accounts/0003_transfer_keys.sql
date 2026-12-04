CREATE TABLE `transfer_keys` (
	`address` text NOT NULL,
	`version` integer NOT NULL,
	`signing` text NOT NULL,
	`encryption` text NOT NULL,
	`fingerprint` text NOT NULL,
	`closed_at` text,
	PRIMARY KEY(`address`, `version`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transfer_keys_active` ON `transfer_keys` (`address`) WHERE "transfer_keys"."closed_at" IS NULL;