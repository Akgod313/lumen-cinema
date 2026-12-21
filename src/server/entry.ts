import { TRPCError } from "@trpc/server";
import { and, or, eq, gt, isNull, sql, desc } from "drizzle-orm";
import { z } from "zod";
import {
  holds,
  passes,
  testPayments,
  admissions,
  halls,
  companies,
  events,
} from "./schema";
import { type Store, query } from "./supabase";
import type { MemberContext } from "./business";
import { allSeats, bySeat, type Show, type Ticket } from "../lib/catalog";
import { asFilm } from "../lib/events";

type Key = { hallId: string; start: number; performanceId?: string };
type Staff = MemberContext & { companyId: string };
export const passKey = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{32}$/),
});
export const bookingKey = z.object({ bookingId: z.string().min(1).max(64) });
export const seatSet = z
  .array(z.string().regex(/^[A-N][1-9][0-9]?$/))
  .min(1)
  .max(10);
function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}
export function checkSeats(hall: Show["hall"], seats: string[]) {
  const valid = new Set(allSeats(hall));
  if (seats.some((s) => !valid.has(s)) || new Set(seats).size !== seats.length)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Choose distinct seats inside this hall.",
    });
  return seats.sort(bySeat);
}
export function currentShow(key: Key, movieId: string) {
  return key.performanceId
    ? sql`exists(select 1 from performances p where p.id=${key.performanceId} and p.hallId=${key.hallId} and p.start=${key.start} and p.eventId=${movieId})`
    : sql`(not exists(select 1 from performances p where p.hallId=${key.hallId}) or exists(select 1 from admissions a where a.hallId=${key.hallId} and a.start=${key.start} and a.movieId=${movieId}))`;
}
// This expression runs inside the reservation statement, even for older clients.
export function available(
  key: Key,
  seats: string[],
  userId: string,
  holdId?: string,
) {
  const now = Date.now(),
    chosen = JSON.stringify(seats);
  const free = sql`not exists(select 1 from holds h,json_each(h.seats) j where h.hallId=${key.hallId} and h.start=${key.start} and h.expires>${now} and h.id<>${holdId ?? ""} and j.value in (select value from json_each(${chosen})))`;
  if (!holdId) return free;
  return sql`${free} and exists(select 1 from holds h where h.id=${holdId} and h.userId=${userId} and h.hallId=${key.hallId} and h.start=${key.start} and h.performanceId is ${key.performanceId ?? null} and h.expires>${now} and h.seats=${chosen})`;
}
export async function reserve(
  ctx: MemberContext,
  key: Key & { seats: string[] },
  show: Show,
) {
  const seats = checkSeats(show.hall, key.seats),
    userId = ctx.user.id,
    now = Date.now(),
    expires = Math.min(key.start, now + 300000);
  const { hallId, start } = key,
    id = crypto.randomUUID(),
    performanceId = key.performanceId ?? null;
  const [held] = await query(
    ctx.db,
    "hold",
    { hallId, start, performanceId, id, userId, seats },
    (db) =>
      db
        .insert(holds)
        .select(
          db
            .select({
              userId: sql<string>`${userId}`.as("userId"),
              id: sql<string>`${id}`.as("id"),
              hallId: halls.id,
              start: sql<number>`${start}`.as("start"),
              performanceId: sql<string | null>`${performanceId}`.as(
                "performanceId",
              ),
              seats: sql<string[]>`${JSON.stringify(seats)}`.as("seats"),
              expires: sql<number>`${expires}`.as("expires"),
            })
            .from(halls)
            .innerJoin(companies, eq(companies.id, halls.companyId))
            .where(
              and(
                eq(halls.id, hallId),
                eq(companies.published, true),
                currentShow(key, show.movieId),
                available(key, seats, userId),
                sql`not exists(select 1 from admissions a where a.hallId=${hallId} and a.start=${start} and a.seat in (select value from json_each(${JSON.stringify(seats)})))`,
              ),
            ),
        )
        .onConflictDoUpdate({
          target: holds.userId,
          set: { hallId, id, start, performanceId, seats, expires },
          setWhere: sql`holds.expires<=${now}`,
        })
        .returning({
          id: holds.id,
          expires: holds.expires,
          seats: holds.seats,
        }),
  );
  if (!held)
    conflict(
      "Seats are unavailable or you already have a hold. Release the other hold or wait for it to expire.",
    );
  return { ...held, serverTime: Date.now() };
}
export async function release(ctx: MemberContext, id: string) {
  await query(ctx.db, "release", { id, userId: ctx.user.id }, (db) =>
    db
      .delete(holds)
      .where(and(eq(holds.id, id), eq(holds.userId, ctx.user.id)))
      .returning({ id: holds.id }),
  );
  return true;
}
export async function availability(db: Store, key: Key, userId?: string) {
  const now = Date.now();
  const rows = await query(db, "heldSeats", { ...key, userId }, (db) =>
    db
      .select({
        elsewhere: sql<number>`case when hallId=${key.hallId} and start=${key.start} then 0 else 1 end`,
        seats: holds.seats,
        expires: holds.expires,
        id: sql<string | null>`case when userId=${userId ?? null} then id end`,
      })
      .from(holds)
      .where(
        and(
          or(
            and(eq(holds.hallId, key.hallId), eq(holds.start, key.start)),
            userId ? eq(holds.userId, userId) : undefined,
          ),
          gt(holds.expires, now),
        ),
      ),
  );
  const mine = rows.find((r) => r.id && !r.elsewhere),
    other = rows.find((r) => r.id && r.elsewhere);
  return {
    other: other?.id ?? null,
    held: rows.filter((r) => !r.id && !r.elsewhere).flatMap((r) => r.seats),
    mine: mine?.id
      ? { id: mine.id, expires: mine.expires, seats: mine.seats }
      : null,
    serverTime: Date.now(),
  };
}
type Filter =
  | { userId: string; bookingId?: string }
  | { actor: string; companyId: string; bookingId?: string; code?: string };
async function active(db: Store, filter: Filter) {
  const personal = "userId" in filter;
  const rows = await query(
    db,
    personal ? "tickets" : "findPass",
    { ...filter, includeEvents: true, includeEntry: true },
    (db) =>
      db
        .select({
          ticket: admissions,
          listing: events.details,
          hall: halls,
          venue: { name: companies.name, city: companies.city },
          payment: {
            id: testPayments.id,
            method: testPayments.method,
            amount: testPayments.amount,
          },
          entryCode: personal ? passes.code : sql<null>`null`,
          rating: passes.rating,
          feedback: passes.feedback,
          terms: passes.terms,
          checkedAt: passes.checkedAt,
          ends: passes.ends,
        })
        .from(admissions)
        .innerJoin(passes, eq(passes.bookingId, admissions.bookingId))
        .leftJoin(
          testPayments,
          eq(testPayments.bookingId, admissions.bookingId),
        )
        .innerJoin(halls, eq(admissions.hallId, halls.id))
        .innerJoin(companies, eq(companies.id, halls.companyId))
        .leftJoin(
          events,
          and(
            eq(events.id, admissions.movieId),
            eq(events.companyId, halls.companyId),
          ),
        )
        .where(
          and(
            personal
              ? eq(admissions.userId, filter.userId)
              : eq(halls.companyId, filter.companyId),
            filter.bookingId
              ? eq(admissions.bookingId, filter.bookingId)
              : undefined,
            !personal && filter.code ? eq(passes.code, filter.code) : undefined,
          ),
        )
        .orderBy(desc(admissions.bookedAt)),
  );
  const grouped = new Map<string, Ticket>();
  for (const {
    ticket,
    hall,
    venue,
    listing,
    payment,
    entryCode,
    rating,
    feedback,
    terms,
    checkedAt,
    ends,
  } of rows) {
    const { bookingId, seat, movieId, bookedAt, start, price, category } =
      ticket;
    if (!grouped.has(bookingId))
      grouped.set(bookingId, {
        venue,
        ...(payment ? { payment } : {}),
        film: listing ? asFilm(movieId, listing) : undefined,
        category,
        hall,
        bookingId,
        movieId,
        bookedAt,
        start,
        price,
        seats: [],
        seatPrices: {},
        ...(personal && rating ? { rating, feedback } : {}),
        ...(terms ? { terms } : {}),
        checkedAt,
        ends,
        entryCode:
          personal && !checkedAt && ends > Date.now()
            ? (entryCode ?? undefined)
            : undefined,
      });
    const t = grouped.get(bookingId)!;
    t.seats.push(seat);
    t.seatPrices[seat] = price;
  }
  return [...grouped.values()].map((t) => ({
    ...t,
    seats: t.seats.sort(bySeat),
  }));
}
export async function history(ctx: MemberContext) {
  const userId = ctx.user.id;
  const [current, cancelled] = await Promise.all([
    active(ctx.db, { userId }),
    query(ctx.db, "cancelled", { userId }, (db) =>
      db
        .select({ snapshot: passes.snapshot, cancelledAt: passes.cancelledAt })
        .from(passes)
        .where(and(eq(passes.userId, userId), gt(passes.cancelledAt, 0))),
    ),
  ]);
  const archive = cancelled.map((row) => ({
    ...row.snapshot!,
    cancelledAt: row.cancelledAt,
  }));
  const ids = new Set(archive.map((t) => t.bookingId));
  return [...current.filter((t) => !ids.has(t.bookingId)), ...archive].sort(
    (a, b) => b.bookedAt - a.bookedAt,
  );
}
export async function cancel(
  ctx: MemberContext,
  bookingId: string,
  companyId?: string,
) {
  const actor = ctx.user.id;
  const [ticket] = await active(
    ctx.db,
    companyId ? { actor, companyId, bookingId } : { userId: actor, bookingId },
  );
  if (!ticket) conflict("This booking is unavailable or already cancelled.");
  if (ticket.checkedAt || ticket.start <= Date.now())
    conflict("Checked-in or started bookings cannot be cancelled.");
  if (!companyId && ticket.terms && ticket.terms.until <= Date.now())
    conflict(
      "The venue’s cancellation window has closed. Contact the venue for help.",
    );
  const snapshot: Ticket = { ...ticket, entryCode: undefined };
  const now = Date.now();
  const [row] = await query(
    ctx.db,
    companyId ? "staffCancel" : "cancel",
    { actor, companyId, bookingId, snapshot },
    (db) =>
      db
        .update(passes)
        .set({ cancelledAt: now, cancelledBy: actor, snapshot })
        .where(
          and(
            eq(passes.bookingId, bookingId),
            companyId
              ? eq(passes.companyId, companyId)
              : eq(passes.userId, actor),
            gt(passes.start, now),
            companyId
              ? undefined
              : sql`coalesce(json_extract(terms,'$.until'),start)>${now}`,
            isNull(passes.checkedAt),
            isNull(passes.cancelledAt),
          ),
        )
        .returning({ id: passes.bookingId }),
  );
  if (!row) conflict("The booking changed. Refresh and check its status.");
  return row;
}
export async function inspect(ctx: Staff, code: string) {
  const [ticket] = await active(ctx.db, {
    companyId: ctx.companyId,
    actor: ctx.user.id,
    code,
  });
  if (!ticket)
    throw new TRPCError({
      code: "NOT_FOUND",
      message:
        "Pass not valid here. Check the workspace, code and cancellation status.",
    });
  const now = Date.now(),
    opens = ticket.start - 3600000;
  return {
    ticket,
    opens,
    status: ticket.checkedAt
      ? "used"
      : now < opens
        ? "early"
        : now >= ticket.ends!
          ? "ended"
          : "ready",
  };
}
export async function admit(ctx: Staff, code: string) {
  const actor = ctx.user.id,
    now = Date.now(),
    companyId = ctx.companyId;
  const [row] = await query(ctx.db, "admit", { actor, companyId, code }, (db) =>
    db
      .update(passes)
      .set({ checkedAt: now, checkedBy: actor })
      .where(
        and(
          eq(passes.code, code),
          eq(passes.companyId, companyId),
          isNull(passes.checkedAt),
          isNull(passes.cancelledAt),
          sql`start<=${now + 3600000}`,
          gt(passes.ends, now),
        ),
      )
      .returning({ bookingId: passes.bookingId, checkedAt: passes.checkedAt }),
  );
  if (!row)
    conflict(
      "Do not admit. This pass is outside the entry window, cancelled, already used or for another venue.",
    );
  return row;
}
