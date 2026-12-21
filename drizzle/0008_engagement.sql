CREATE TABLE `gifts` (
	`code` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`percent` integer NOT NULL,
	`issued` integer NOT NULL,
	`voided` integer,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `venue_gifts` ON `gifts` (`companyId`,`issued`);--> statement-breakpoint
CREATE TABLE `waitlist` (
	`userId` text NOT NULL,
	`hallId` text NOT NULL,
	`start` integer NOT NULL,
	`performanceId` text,
	`title` text NOT NULL,
	`capacity` integer NOT NULL,
	PRIMARY KEY(`userId`, `hallId`, `start`),
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hallId`) REFERENCES `halls`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`performanceId`) REFERENCES `performances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `waiting_show` ON `waitlist` (`hallId`,`start`);--> statement-breakpoint
ALTER TABLE `passes` ADD `rating` integer;--> statement-breakpoint
ALTER TABLE `passes` ADD `feedback` text;--> statement-breakpoint
ALTER TABLE `passes` ADD `gift` text REFERENCES gifts(code);--> statement-breakpoint
CREATE UNIQUE INDEX `active_gift` ON `passes` (`gift`) WHERE cancelledAt is null;
--> statement-breakpoint
CREATE TRIGGER clear_wait AFTER INSERT ON admissions BEGIN
 DELETE FROM waitlist WHERE userId=NEW.userId AND hallId=NEW.hallId AND start=NEW.start;
END;
--> statement-breakpoint
CREATE TRIGGER check_gift BEFORE UPDATE OF gift ON passes
WHEN NEW.gift IS NOT NULL AND NOT EXISTS(SELECT 1 FROM gifts WHERE code=NEW.gift AND companyId=NEW.companyId AND voided IS NULL)
BEGIN SELECT RAISE(ABORT,'Invalid gift'); END;
