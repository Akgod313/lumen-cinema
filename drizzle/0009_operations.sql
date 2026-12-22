CREATE TABLE `activity` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`companyId` text NOT NULL,
	`bookingId` text,
	`kind` text NOT NULL,
	`at` integer NOT NULL,
	`actor` text,
	`topic` text,
	`body` text,
	`unread` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bookingId`) REFERENCES `passes`(`bookingId`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `activity_venue` ON `activity` (`companyId`,`id`);--> statement-breakpoint
CREATE INDEX `activity_ticket` ON `activity` (`bookingId`,`id`);
--> statement-breakpoint
CREATE TRIGGER log_confirmed AFTER insert ON passes BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,new.bookingId,'confirmed',cast(unixepoch('subsec')*1000 as integer),null,1);
END;
--> statement-breakpoint
CREATE TRIGGER log_cancelled AFTER update of "cancelledAt" ON passes WHEN new."cancelledAt" is not null and old."cancelledAt" is null BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,new.bookingId,'cancelled',cast(unixepoch('subsec')*1000 as integer),case when new."cancelledBy"<>new."userId" then new."cancelledBy" end,1);
END;
--> statement-breakpoint
CREATE TRIGGER log_admitted AFTER update of "checkedAt" ON passes WHEN new."checkedAt" is not null and old."checkedAt" is null BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,new.bookingId,'admitted',cast(unixepoch('subsec')*1000 as integer),new."checkedBy",1);
END;
--> statement-breakpoint
CREATE TRIGGER log_opened AFTER update of published ON companies WHEN new.published and not old.published BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.id,null,'opened',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_paused AFTER update of published ON companies WHEN old.published and not new.published BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.id,null,'paused',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_branding AFTER update of revision ON companies WHEN new.revision<>old.revision BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.id,null,'branding',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_invited AFTER insert ON staff BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,null,'invited',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_joined AFTER update of "userId" ON staff WHEN new."userId" is not null and old."userId" is null BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,null,'joined',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_revoked AFTER delete ON staff BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(old.companyId,null,'revoked',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_issued AFTER insert ON gifts BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,null,'issued',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_voided AFTER update of voided ON gifts WHEN new.voided is not null and old.voided is null BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,null,'voided',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_hallAdded AFTER insert ON halls BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,null,'hallAdded',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_hallRemoved AFTER delete ON halls BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(old.companyId,null,'hallRemoved',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_priced AFTER update of pricing ON halls BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES(new.companyId,null,'priced',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_scheduled AFTER insert ON performances WHEN (select idCompany.companyId from halls idCompany where idCompany.id=new.hallId) is not null BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES((select idCompany.companyId from halls idCompany where idCompany.id=new.hallId),null,'scheduled',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
--> statement-breakpoint
CREATE TRIGGER log_unscheduled AFTER delete ON performances WHEN (select idCompany.companyId from halls idCompany where idCompany.id=old.hallId) is not null BEGIN
 INSERT INTO activity(companyId,bookingId,kind,at,actor,unread)
 VALUES((select idCompany.companyId from halls idCompany where idCompany.id=old.hallId),null,'unscheduled',cast(unixepoch('subsec')*1000 as integer),null,0);
END;
