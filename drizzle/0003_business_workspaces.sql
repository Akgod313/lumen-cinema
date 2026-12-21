CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`city` text NOT NULL,
	`ownerId` text,
	`published` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`ownerId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `company_owner` ON `companies` (`ownerId`);--> statement-breakpoint
CREATE TABLE `staff` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`userId` text,
	`role` text NOT NULL,
	`label` text NOT NULL,
	`inviteHash` text,
	`expires` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_inviteHash_unique` ON `staff` (`inviteHash`);--> statement-breakpoint
CREATE UNIQUE INDEX `company_member` ON `staff` (`companyId`,`userId`);--> statement-breakpoint
CREATE INDEX `staff_user` ON `staff` (`userId`);--> statement-breakpoint
DROP INDEX `hall_name`;--> statement-breakpoint
ALTER TABLE `halls` ADD `companyId` text DEFAULT 'lumen' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `hall_name` ON `halls` (`companyId`,lower("name"));
--> statement-breakpoint
INSERT INTO companies (id,name,city,published) VALUES ('lumen','Lumen Cinema','Bengaluru',1);
