import type { Brand, Offer, Terms } from "../lib/brand";
import type { Ticket } from "../lib/catalog";
import type { Listing, Tier } from "../lib/events";
import type { Pricing } from "../lib/pricing";
import type { Plan } from "../lib/seatPlan";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const users = sqliteTable("users", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  role: text({ enum: ["user", "admin"] })
    .notNull()
    .default("user"),
  password: text(),
});
export const sessions = sqliteTable("sessions", {
  key: text().primaryKey(),
  userId: text()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: integer().notNull(),
});
export const companies = sqliteTable(
  "companies",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    city: text().notNull(),
    brand: text({ mode: "json" }).$type<Brand>(),
    offers: text({ mode: "json" }).$type<Offer[]>(),
    slug: text().unique(),
    revision: integer().notNull().default(0),
    ownerId: text().references(() => users.id),
    published: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("company_owner").on(t.ownerId)],
);
export const staff = sqliteTable(
  "staff",
  {
    id: text().primaryKey(),
    companyId: text()
      .notNull()
      .references(() => companies.id),
    userId: text().references(() => users.id),
    role: text({ enum: ["manager", "analyst"] }).notNull(),
    label: text().notNull(),
    inviteHash: text().unique(),
    expires: integer().notNull(),
  },
  (t) => [
    uniqueIndex("company_member").on(t.companyId, t.userId),
    index("staff_user").on(t.userId),
  ],
);
export const halls = sqliteTable(
  "halls",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    companyId: text().notNull().default("lumen"),
    rows: integer().notNull(),
    cols: integer().notNull(),
    format: text({ enum: ["IMAX", "Dolby Atmos", "2D"] }).notNull(),
    price: integer().notNull(),
    rotation: integer().notNull(),
    pricing: text({ mode: "json" }).$type<Pricing>(),
    layout: text({ mode: "json" }).$type<Plan>(),
  },
  (t) => [uniqueIndex("hall_name").on(t.companyId, sql`lower(${t.name})`)],
);

export const events = sqliteTable(
  "events",
  {
    id: text().primaryKey(),
    companyId: text()
      .notNull()
      .references(() => companies.id),
    details: text({ mode: "json" }).$type<Listing>().notNull(),
    revision: integer().notNull().default(1),
  },
  (t) => [index("event_company").on(t.companyId)],
);
export const performances = sqliteTable(
  "performances",
  {
    id: text().primaryKey(),
    hallId: text()
      .notNull()
      .references(() => halls.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id),
    start: integer().notNull(),
    ends: integer().notNull(),
    tiers: text({ mode: "json" }).$type<Tier[]>().notNull(),
  },
  (t) => [
    uniqueIndex("performance_slot").on(t.hallId, t.start),
    index("performance_event").on(t.eventId),
  ],
);

// One row per admission. A single multi-row INSERT is the atomic reservation.
// The booking ID groups admissions into a receipt, even for nonadjacent seats.
export const admissions = sqliteTable(
  "admissions",
  {
    hallId: text()
      .notNull()
      .references(() => halls.id, { onDelete: "restrict" }),
    start: integer().notNull(),
    seat: text().notNull(),
    bookingId: text().notNull(),
    bookedAt: integer().notNull(),
    movieId: text().notNull(),
    category: text(),
    price: integer().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.hallId, t.start, t.seat] }),
    index("user_bookings").on(t.userId),
    index("admission_booking").on(t.bookingId),
    index("show_time").on(t.start),
  ],
);
export const holds = sqliteTable(
  "holds",
  {
    userId: text()
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    id: text().notNull().unique(),
    hallId: text()
      .notNull()
      .references(() => halls.id, { onDelete: "cascade" }),
    start: integer().notNull(),
    performanceId: text(),
    seats: text({ mode: "json" }).$type<string[]>().notNull(),
    expires: integer().notNull(),
  },
  (t) => [index("hold_by_show").on(t.hallId, t.start, t.expires)],
);
export const waitlist = sqliteTable(
  "waitlist",
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hallId: text()
      .notNull()
      .references(() => halls.id, { onDelete: "cascade" }),
    start: integer().notNull(),
    performanceId: text().references(() => performances.id, {
      onDelete: "cascade",
    }),
    title: text().notNull(),
    capacity: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.hallId, t.start] }),
    index("waiting_show").on(t.hallId, t.start),
  ],
);
export const gifts = sqliteTable(
  "gifts",
  {
    code: text().primaryKey(),
    companyId: text()
      .notNull()
      .references(() => companies.id),
    percent: integer().notNull(),
    issued: integer().notNull(),
    voided: integer(),
  },
  (t) => [index("venue_gifts").on(t.companyId, t.issued)],
);
export const passes = sqliteTable(
  "passes",
  {
    bookingId: text().primaryKey(),
    code: text().notNull().unique(),
    userId: text()
      .notNull()
      .references(() => users.id),
    companyId: text()
      .notNull()
      .references(() => companies.id),
    start: integer().notNull(),
    ends: integer().notNull(),
    checkedAt: integer(),
    checkedBy: text(),
    cancelledAt: integer(),
    cancelledBy: text(),
    rating: integer(),
    feedback: text(),
    gift: text().references(() => gifts.code),
    terms: text({ mode: "json" }).$type<Terms>(),
    snapshot: text({ mode: "json" }).$type<Ticket>(),
  },
  (t) => [
    uniqueIndex("active_gift")
      .on(t.gift)
      .where(sql`cancelledAt is null`),
    index("personal_passes").on(t.userId),
    index("company_passes").on(t.companyId, t.start),
  ],
);
// Only simulated attempts. A pass cancellation also records the effective refund time.
export const testPayments = sqliteTable(
  "testPayments",
  {
    id: text().primaryKey(),
    companyId: text()
      .notNull()
      .references(() => companies.id),
    bookingId: text()
      .unique()
      .references(() => passes.bookingId),
    holdId: text().notNull(),
    outcome: text({ enum: ["sale", "decline"] }).notNull(),
    method: text({ enum: ["UPI", "Card"] }).notNull(),
    amount: integer().notNull(),
    at: integer().notNull(),
    title: text().notNull(),
    hall: text().notNull(),
  },
  (t) => [
    uniqueIndex("one_attempt_per_outcome").on(t.holdId, t.outcome),
    index("company_activity").on(t.companyId, t.at),
  ],
);
// Message bodies are visible only in an authorised booking thread.
export const activity = sqliteTable(
  "activity",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    companyId: text()
      .notNull()
      .references(() => companies.id),
    bookingId: text().references(() => passes.bookingId),
    kind: text().notNull(),
    at: integer().notNull(),
    actor: text(),
    topic: text(),
    body: text(),
    unread: integer().notNull().default(0),
  },
  (t) => [
    index("activity_venue").on(t.companyId, t.id),
    index("activity_ticket").on(t.bookingId, t.id),
  ],
);
export const settings = sqliteTable("settings", {
  key: text().primaryKey(),
  value: text().notNull(),
});
export type Hall = Omit<
  typeof halls.$inferSelect,
  "layout" | "pricing" | "companyId"
> & {
  companyId?: string;
  pricing?: Pricing | null;
  layout?: Plan | null;
};
export type PublicUser = Omit<typeof users.$inferSelect, "password">;
export type Admission = typeof admissions.$inferSelect;
