CREATE TABLE `holds` (
	`userId` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`hallId` text NOT NULL,
	`start` integer NOT NULL,
	`performanceId` text,
	`seats` text NOT NULL,
	`expires` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hallId`) REFERENCES `halls`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `holds_id_unique` ON `holds` (`id`);--> statement-breakpoint
CREATE INDEX `hold_by_show` ON `holds` (`hallId`,`start`,`expires`);--> statement-breakpoint
CREATE TABLE `passes` (
	`bookingId` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`userId` text NOT NULL,
	`companyId` text NOT NULL,
	`start` integer NOT NULL,
	`ends` integer NOT NULL,
	`checkedAt` integer,
	`checkedBy` text,
	`cancelledAt` integer,
	`cancelledBy` text,
	`snapshot` text,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passes_code_unique` ON `passes` (`code`);--> statement-breakpoint
CREATE INDEX `personal_passes` ON `passes` (`userId`);--> statement-breakpoint
CREATE INDEX `company_passes` ON `passes` (`companyId`,`start`);--> statement-breakpoint
CREATE INDEX `admission_booking` ON `admissions` (`bookingId`);
--> statement-breakpoint
-- Legacy shows use their catalogue runtime. Custom shows have an explicit end.
INSERT INTO passes(bookingId,code,userId,companyId,start,ends)
SELECT a.bookingId,lower(hex(randomblob(16))),a.userId,h.companyId,a.start,
 COALESCE(p.ends,a.start+60000*(CASE a.movieId WHEN 'dune' THEN 166 WHEN 'batman' THEN 176 WHEN 'interstellar' THEN 169 WHEN 'spider' THEN 140 ELSE 180 END))
FROM admissions a JOIN halls h ON h.id=a.hallId LEFT JOIN performances p ON p.hallId=a.hallId AND p.start=a.start
GROUP BY a.bookingId,a.userId,h.companyId,a.start,a.hallId;
--> statement-breakpoint
CREATE TRIGGER issue_pass AFTER INSERT ON admissions BEGIN
 INSERT INTO passes(bookingId,code,userId,companyId,start,ends)
 SELECT NEW.bookingId,lower(hex(randomblob(16))),NEW.userId,h.companyId,NEW.start,
 COALESCE(p.ends,NEW.start+60000*(CASE NEW.movieId WHEN 'dune' THEN 166 WHEN 'batman' THEN 176 WHEN 'interstellar' THEN 169 WHEN 'spider' THEN 140 ELSE 180 END))
 FROM halls h LEFT JOIN performances p ON p.hallId=h.id AND p.start=NEW.start
 WHERE h.id=NEW.hallId ON CONFLICT(bookingId) DO NOTHING;
 DELETE FROM holds WHERE userId=NEW.userId AND hallId=NEW.hallId AND start=NEW.start
 AND EXISTS(SELECT 1 FROM json_each(holds.seats) WHERE value=NEW.seat);
END;
--> statement-breakpoint
CREATE TRIGGER return_seats AFTER UPDATE OF cancelledAt ON passes
WHEN NEW.cancelledAt IS NOT NULL AND OLD.cancelledAt IS NULL BEGIN
 DELETE FROM admissions WHERE bookingId=NEW.bookingId AND userId=NEW.userId;
END;
