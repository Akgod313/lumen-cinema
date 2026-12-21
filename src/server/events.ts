import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, eq, gt, sql } from "drizzle-orm";
import { events, halls, performances, type Hall } from "./schema";
import { query, type Store } from "./supabase";
import type { MemberContext } from "./business";
import { asFilm, kinds, themes } from "../lib/events";
import { showId, type Show } from "../lib/catalog";
import { schedule, day } from "./schedule";

type Context = MemberContext & { companyId: string };
const actor = (ctx: Context) => ({
  companyId: ctx.companyId,
  actor: ctx.user.id,
});
function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}
const uuid = z.string().uuid();
export const draft = z.object({
  id: uuid.optional(),
  revision: z.number().int().positive().optional(),
  details: z.object({
    title: z.string().trim().min(2).max(90),
    kind: z.enum(kinds),
    language: z.string().trim().min(1).max(32),
    minutes: z.number().int().min(5).max(720),
    artist: z.string().trim().max(90),
    genre: z.string().trim().max(32),
    description: z.string().trim().max(600),
    theme: z.enum(themes),
  }),
});
export const slot = z.object({
  eventId: uuid,
  revision: z.number().int().positive(),
  hallId: z.string().min(1).max(64),
  start: z.number().int().positive().safe(),
  tiers: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(32),
        price: z.number().int().min(50).max(5000).nullable(),
      }),
    )
    .min(1)
    .max(8),
});
export const byId = z.object({ id: uuid });
export function library(ctx: Context) {
  return query(ctx.db, "library", actor(ctx), (db) =>
    db.select().from(events).where(eq(events.companyId, ctx.companyId)),
  );
}
const unused = sql`not exists(select 1 from performances p where p.eventId=events.id)`;
export async function save(ctx: Context, input: z.infer<typeof draft>) {
  const id = input.id ?? crypto.randomUUID();
  const { companyId } = ctx;
  const [row] = await query(
    ctx.db,
    "saveEvent",
    { ...actor(ctx), ...input, id, editing: !!input.id },
    (db) =>
      input.id
        ? db
            .update(events)
            .set({ details: input.details, revision: sql`revision+1` })
            .where(
              and(
                eq(events.id, id),
                eq(events.companyId, companyId),
                eq(events.revision, input.revision ?? 0),
                unused,
              ),
            )
            .returning({ id: events.id })
        : db
            .insert(events)
            .values({ id, companyId, details: input.details })
            .returning({ id: events.id }),
  );
  if (!row)
    conflict(
      "This event changed or already has shows. Duplicate it to create a new edition.",
    );
  return row;
}
export async function discard(ctx: Context, { id }: z.infer<typeof byId>) {
  const [row] = await query(
    ctx.db,
    "discardEvent",
    { ...actor(ctx), id },
    (db) =>
      db
        .delete(events)
        .where(
          and(eq(events.id, id), eq(events.companyId, ctx.companyId), unused),
        )
        .returning({ id: events.id }),
  );
  if (!row) conflict("Only unscheduled events can be deleted.");
  return row;
}
export async function scheduleEvent(ctx: Context, input: z.infer<typeof slot>) {
  const { companyId } = ctx,
    { eventId, revision, hallId, start, tiers } = input;
  if (start % 60000 || start <= Date.now() || start > Date.now() + 366 * day)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Choose a future minute within 366 days.",
    });
  if (new Set(tiers.map((t) => t.name.toLowerCase())).size !== tiers.length)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Give each ticket category a different name.",
    });
  const event = (await library(ctx)).find(
    (e) => e.id === eventId && e.revision === revision,
  );
  if (!event) conflict("Choose a current event from this workspace.");
  const ends = start + event.details.minutes * 60000,
    id = crypto.randomUUID();
  // Validate the event revision, hall ownership and both kinds of conflicts inside the write.
  const [row] = await query(
    ctx.db,
    "scheduleEvent",
    { ...actor(ctx), ...input, id },
    (db) =>
      db
        .insert(performances)
        .select(
          db
            .select({
              id: sql<string>`${id}`.as("id"),
              hallId: halls.id,
              eventId: events.id,
              start: sql<number>`${start}`.as("start"),
              ends: sql<number>`${ends}`.as("ends"),
              tiers: sql<typeof tiers>`${JSON.stringify(tiers)}`.as("tiers"),
            })
            .from(events)
            .innerJoin(halls, eq(halls.companyId, events.companyId))
            .where(
              and(
                eq(events.companyId, companyId),
                eq(events.id, eventId),
                eq(events.revision, revision),
                eq(halls.id, hallId),
                sql`not exists(select 1 from performances p where p.hallId=${hallId} and p.start<${ends} and p.ends>${start})`,
                sql`not exists(select 1 from holds h where h.hallId=${hallId} and h.performanceId is null and h.expires>${Date.now()})`,
                sql`not exists(select 1 from admissions a where a.hallId=${hallId} and a.category is null and a.start<${ends} and a.start+10800000>${start})`,
              ),
            ),
        )
        .returning({ id: performances.id }),
  );
  if (!row)
    conflict(
      "This time overlaps a show or the hall or event changed. Booked demo films reserve a three-hour block.",
    );
  return row;
}
export async function unschedule(ctx: Context, { id }: z.infer<typeof byId>) {
  const [row] = await query(ctx.db, "unschedule", { ...actor(ctx), id }, (db) =>
    db
      .delete(performances)
      .where(
        and(
          eq(performances.id, id),
          gt(performances.start, Date.now()),
          sql`exists(select 1 from halls h where h.id=performances.hallId and h.companyId=${ctx.companyId})`,
          sql`not exists(select 1 from holds h where h.performanceId=performances.id and h.expires>${Date.now()})`,
          sql`not exists(select 1 from admissions a where a.hallId=performances.hallId and a.start=performances.start)`,
        ),
      )
      .returning({ id: performances.id }),
  );
  if (!row)
    conflict(
      "Only upcoming shows without bookings or active holds can be removed.",
    );
  return row;
}
export function calendar(
  db: Store,
  companyId: string,
  actor?: string,
  hallId?: string,
) {
  return query(db, "calendar", { companyId, actor, hallId }, (db) =>
    db
      .select({ slot: performances, details: events.details })
      .from(performances)
      .innerJoin(events, eq(events.id, performances.eventId))
      .where(
        and(
          eq(events.companyId, companyId),
          hallId ? eq(performances.hallId, hallId) : undefined,
        ),
      ),
  );
}
type Calendar = Awaited<ReturnType<typeof calendar>>;
export function upcoming(
  rooms: Hall[],
  entries: Calendar,
  sales: { hallId: string; start: number }[],
): Show[] {
  const custom = new Set(entries.map((e) => e.slot.hallId)),
    byHall = new Map(rooms.map((h) => [h.id, h]));
  const sold = new Set(sales.map((a) => showId(a.hallId, a.start)));
  const shows = schedule(rooms.filter((h) => h.companyId === "lumen")).filter(
    (s) =>
      !custom.has(s.hall.id) ||
      (sold.has(s.id) &&
        !entries.some(
          (e) => e.slot.hallId === s.hall.id && e.slot.start === s.start,
        )),
  );
  for (const { slot: s, details } of entries) {
    const hall = byHall.get(s.hallId);
    if (hall && s.start > Date.now())
      shows.push({
        id: showId(s.hallId, s.start),
        performanceId: s.id,
        film: asFilm(s.eventId, details),
        movieId: s.eventId,
        tiers: s.tiers,
        hall,
        start: s.start,
      });
  }
  return shows.sort((a, b) => a.start - b.start);
}
