CREATE TABLE `testPayments` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`bookingId` text,
	`holdId` text NOT NULL,
	`outcome` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	`at` integer NOT NULL,
	`title` text NOT NULL,
	`hall` text NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bookingId`) REFERENCES `passes`(`bookingId`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `testPayments_bookingId_unique` ON `testPayments` (`bookingId`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_attempt_per_outcome` ON `testPayments` (`holdId`,`outcome`);--> statement-breakpoint
CREATE INDEX `company_activity` ON `testPayments` (`companyId`,`at`);