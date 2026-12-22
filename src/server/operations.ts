import { and, desc, eq, gt, isNotNull, lte, lt, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { subjects } from "../lib/operations";
import { bookingKey } from "./entry";
import { activity, passes } from "./schema";
import { query } from "./supabase";
import { access, type MemberContext } from "./business";

const sequence = z.number().int().nonnegative().safe();
export const receipt = bookingKey.extend({ through: sequence });
export const note = bookingKey.extend({
  last: sequence,
  topic: z.enum(subjects),
  body: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .refine((t) => !/[\x00-\x08\x0b-\x1f]/.test(t)),
});
export const reply = note.extend({ resolve: z.boolean() });
export const page = z.object({ before: sequence.optional() });
const latest = sql<number>`coalesce((select max(m.id) from activity m where m.bookingId=passes.bookingId and m.body is not null),0)`;

export async function thread(
  ctx: MemberContext,
  bookingId: string,
  companyId?: string,
) {
  const actor = ctx.user.id;
  // Only a booking holder can initiate a conversation. Staff need a request.
  const [pass] = await query(
    ctx.db,
    "caseAccess",
    { bookingId, actor, companyId },
    (db) =>
      db
        .select({ bookingId: passes.bookingId, start: passes.start })
        .from(passes)
        .where(
          and(
            eq(passes.bookingId, bookingId),
            companyId
              ? and(eq(passes.companyId, companyId), gt(latest, 0))
              : eq(passes.userId, actor),
          ),
        ),
  );
  if (!pass)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This ticket conversation is unavailable.",
    });
  const entries = await query(
    ctx.db,
    "caseThread",
    { bookingId, actor, companyId },
    (db) =>
      db
        .select({
          id: activity.id,
          kind: activity.kind,
          at: activity.at,
          topic: activity.topic,
          body: activity.body,
        })
        .from(activity)
        .innerJoin(passes, eq(passes.bookingId, activity.bookingId))
        .where(
          and(
            eq(passes.bookingId, bookingId),
            companyId
              ? eq(passes.companyId, companyId)
              : eq(passes.userId, actor),
          ),
        )
        .orderBy(activity.id),
  );
  return { start: pass.start, entries };
}
export async function writeNote(
  ctx: MemberContext,
  input: z.infer<typeof note>,
  companyId?: string,
  resolve = false,
) {
  const actor = ctx.user.id,
    { bookingId, last, topic, body } = input;
  const kind = companyId ? (resolve ? "resolved" : "answer") : "request";
  // Optimistic concurrency is checked inside the insert. A reply can only
  // address a pending request, and a customer may reopen an answered case.
  const prior = sql`(select kind from activity where id=${last} and bookingId=passes.bookingId)`;
  const [added] = await query(
    ctx.db,
    "casePost",
    { bookingId, actor, companyId, last, topic, body, kind },
    (db) =>
      db
        .insert(activity)
        .select(
          db
            .select({
              id: sql<number>`null`.as("id"),
              companyId: passes.companyId,
              bookingId: passes.bookingId,
              kind: sql<string>`${kind}`.as("kind"),
              at: sql<number>`${Date.now()}`.as("at"),
              actor: sql<string | null>`${companyId ? actor : null}`.as(
                "actor",
              ),
              topic: sql<string>`${topic}`.as("topic"),
              body: sql<string>`${body}`.as("body"),
              unread: sql<number>`${companyId ? 1 : 0}`.as("unread"),
            })
            .from(passes)
            .where(
              and(
                eq(passes.bookingId, bookingId),
                eq(latest, last),
                companyId
                  ? and(
                      eq(passes.companyId, companyId),
                      sql`${prior}='request' and (select topic from activity where id=${last})=${topic}`,
                    )
                  : and(
                      eq(passes.userId, actor),
                      sql`coalesce(${prior},'')<>'request'`,
                    ),
              ),
            ),
        )
        .returning({ id: activity.id }),
  );
  if (!added)
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "This conversation has changed or is unavailable. Check the latest message.",
    });
  return added;
}
export function unread(ctx: MemberContext) {
  const actor = ctx.user.id;
  return query(ctx.db, "caseUnread", { actor }, (db) =>
    db
      .select({ bookingId: passes.bookingId })
      .from(passes)
      .where(
        and(
          eq(passes.userId, actor),
          sql`exists(select 1 from activity m where m.bookingId=passes.bookingId and m.unread=1)`,
        ),
      ),
  );
}
export async function read(ctx: MemberContext, input: z.infer<typeof receipt>) {
  const actor = ctx.user.id;
  await query(ctx.db, "caseRead", { ...input, actor }, (db) =>
    db
      .update(activity)
      .set({ unread: 0 })
      .where(
        and(
          eq(activity.bookingId, input.bookingId),
          lte(activity.id, input.through),
          eq(activity.unread, 1),
          sql`exists(select 1 from passes p where p.bookingId=activity.bookingId and p.userId=${actor})`,
        ),
      ),
  );
  return true;
}
export async function desk(ctx: MemberContext, companyId: string) {
  const actor = ctx.user.id;
  const cases = await query(ctx.db, "caseQueue", { actor, companyId }, (db) =>
    db
      .select({
        id: activity.id,
        bookingId: passes.bookingId,
        start: passes.start,
        kind: activity.kind,
        topic: activity.topic,
        at: activity.at,
      })
      .from(activity)
      .innerJoin(passes, eq(passes.bookingId, activity.bookingId))
      .where(
        and(
          eq(activity.companyId, companyId),
          isNotNull(activity.body),
          eq(activity.id, latest),
        ),
      )
      .orderBy(desc(activity.id)),
  );
  const since = Date.now() - 86400000;
  const counts = await query(ctx.db, "caseCounts", { actor, companyId }, (db) =>
    db
      .select({ kind: activity.kind, n: sql<number>`count(*)` })
      .from(activity)
      .where(and(eq(activity.companyId, companyId), gt(activity.at, since)))
      .groupBy(activity.kind),
  );
  return {
    cases,
    counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])) as Record<
      string,
      number
    >,
  };
}
export async function journal(
  ctx: MemberContext,
  companyId: string,
  before?: number,
) {
  await access(ctx, companyId, "owner");
  const actor = ctx.user.id;
  return query(ctx.db, "caseAudit", { actor, companyId, before }, (db) =>
    db
      .select({
        id: activity.id,
        bookingId: activity.bookingId,
        kind: activity.kind,
        at: activity.at,
        staff: sql<
          string | null
        >`case when activity.actor is not null then coalesce((select 'Staff · ' || substr(s.id,-6) from staff s where s.companyId=activity.companyId and s.userId=activity.actor),'Venue team') end`,
      })
      .from(activity)
      .where(
        and(
          eq(activity.companyId, companyId),
          before ? lt(activity.id, before) : undefined,
        ),
      )
      .orderBy(desc(activity.id))
      .limit(51),
  );
}
