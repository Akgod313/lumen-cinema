CREATE TABLE `admissions` (
	`hallId` text NOT NULL,
	`start` integer NOT NULL,
	`seat` text NOT NULL,
	`bookingId` text NOT NULL,
	`bookedAt` integer NOT NULL,
	`movieId` text NOT NULL,
	`price` integer NOT NULL,
	`userId` text NOT NULL,
	PRIMARY KEY(`hallId`, `start`, `seat`),
	FOREIGN KEY (`hallId`) REFERENCES `halls`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `user_bookings` ON `admissions` (`userId`);--> statement-breakpoint
CREATE INDEX `show_time` ON `admissions` (`start`);--> statement-breakpoint
CREATE TABLE `halls` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`rows` integer NOT NULL,
	`cols` integer NOT NULL,
	`format` text NOT NULL,
	`price` integer NOT NULL,
	`rotation` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hall_name` ON `halls` (lower("name"));--> statement-breakpoint
CREATE TABLE `sessions` (
	`key` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`expires` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`password` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);