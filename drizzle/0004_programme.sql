CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`details` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `event_company` ON `events` (`companyId`);--> statement-breakpoint
CREATE TABLE `performances` (
	`id` text PRIMARY KEY NOT NULL,
	`hallId` text NOT NULL,
	`eventId` text NOT NULL,
	`start` integer NOT NULL,
	`ends` integer NOT NULL,
	`tiers` text NOT NULL,
	FOREIGN KEY (`hallId`) REFERENCES `halls`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`eventId`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `performance_slot` ON `performances` (`hallId`,`start`);--> statement-breakpoint
CREATE INDEX `performance_event` ON `performances` (`eventId`);--> statement-breakpoint
ALTER TABLE `admissions` ADD `category` text;