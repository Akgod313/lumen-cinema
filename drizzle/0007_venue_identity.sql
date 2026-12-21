ALTER TABLE `companies` ADD `brand` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `offers` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `slug` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `companies_slug_unique` ON `companies` (`slug`);--> statement-breakpoint
ALTER TABLE `passes` ADD `terms` text;