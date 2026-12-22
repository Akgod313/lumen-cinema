import { unread } from "./operations";
import { and, eq, desc, gt, isNull, isNotNull, lte, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { capacity } from "../lib/seatPlan";
import { filmById, type Show } from "../lib/catalog";
import { memberCode, topics } from "../lib/engagement";
import { companies, gifts, halls, passes, waitlist } from "./schema";
import { query } from "./supabase";
import { code, promo } from "./branding";
import { access, type MemberContext } from "./business";
import { bookingKey } from "./entry";
export const giftCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^G\.[0-9A-F]{20}$/);
export const offerCode = z.union([giftCode, z.literal(memberCode), code]);
export const feedback = bookingKey.extend({
  rating: z.number().int().min(1).max(5),
  topic: z.enum(topics),
});
function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

export async function join(ctx: MemberContext, show: Show) {
  const row = {
    userId: ctx.user.id,
    hallId: show.hall.id,
    start: show.start,
    performanceId: show.performanceId ?? null,
    title: (show.film ?? filmById(show.movieId)).title,
    capacity: capacity(show.hall),
  };
  const { userId, hallId, start } = row,
    now = Date.now();
  const [added] = await query(ctx.db, "waitJoin", row, (db) =>
    db
      .insert(waitlist)
      .select(
        db
          .select({
            userId: sql<string>`${userId}`.as("userId"),
            hallId: halls.id,
            start: sql<number>`${start}`.as("start"),
            performanceId: sql<string | null>`${row.performanceId}`.as(
              "performanceId",
            ),
            title: sql<string>`${row.title}`.as("title"),
            capacity: sql<number>`${row.capacity}`.as("capacity"),
          })
          .from(halls)
          .where(
            and(
              eq(halls.id, hallId),
              sql`exists(select 1 from companies c where c.id=halls.companyId and c.published=1) and
 (select count(*) from admissions where hallId=${hallId} and start=${start})+
 coalesce((select sum(json_array_length(seats)) from holds where hallId=${hallId} and start=${start} and expires>${now} and userId<>${userId}),0)>=${row.capacity}`,
            ),
          ),
      )
      .onConflictDoNothing()
      .returning({ hallId: waitlist.hallId }),
  );
  if (!added)
    conflict(
      "Seats may already be available or you’re on the list. Refresh showtimes.",
    );
  return added;
}
export async function leave(
  ctx: MemberContext,
  key: { hallId: string; start: number },
) {
  const userId = ctx.user.id;
  await query(ctx.db, "waitLeave", { ...key, userId }, (db) =>
    db
      .delete(waitlist)
      .where(
        and(
          eq(waitlist.userId, userId),
          eq(waitlist.hallId, key.hallId),
          eq(waitlist.start, key.start),
        ),
      ),
  );
  return true;
}
export async function inbox(ctx: MemberContext) {
  const userId = ctx.user.id,
    now = Date.now();
  const [waiting, [status], updates] = await Promise.all([
    query(ctx.db, "myWaits", { userId }, (db) =>
      db
        .select({
          hallId: waitlist.hallId,
          start: waitlist.start,
          title: waitlist.title,
          hall: halls.name,
          venue: companies.name,
          companyId: companies.id,
          slug: companies.slug,
          free: sql<number>`waitlist.capacity-(select count(*) from admissions a where a.hallId=waitlist.hallId and a.start=waitlist.start)-coalesce((select sum(json_array_length(x.seats)) from holds x where x.hallId=waitlist.hallId and x.start=waitlist.start and x.expires>${now} and x.userId<>${userId}),0)`,
        })
        .from(waitlist)
        .innerJoin(halls, eq(halls.id, waitlist.hallId))
        .innerJoin(companies, eq(companies.id, halls.companyId))
        .where(
          and(
            eq(waitlist.userId, userId),
            gt(waitlist.start, now),
            eq(companies.published, true),
            sql`(waitlist.performanceId is not null or not exists(select 1 from performances s where s.hallId=waitlist.hallId) or exists(select 1 from admissions a where a.hallId=waitlist.hallId and a.start=waitlist.start and a.category is null))`,
          ),
        )
        .orderBy(waitlist.start),
    ),
    query(ctx.db, "upNext", { userId }, (db) =>
      db
        .select({ soon: sql<number>`count(*)` })
        .from(passes)
        .where(
          and(
            eq(passes.userId, userId),
            gt(passes.start, now),
            lte(passes.start, now + 86400000),
            isNull(passes.checkedAt),
            isNull(passes.cancelledAt),
          ),
        ),
    ),
    unread(ctx),
  ]);
  return {
    waiting,
    soon: status.soon,
    updates: updates.map((t) => t.bookingId),
  };
}
export async function rate(
  ctx: MemberContext,
  input: z.infer<typeof feedback>,
) {
  const userId = ctx.user.id;
  const [saved] = await query(ctx.db, "rate", { userId, ...input }, (db) =>
    db
      .update(passes)
      .set({ rating: input.rating, feedback: input.topic })
      .where(
        and(
          eq(passes.userId, userId),
          eq(passes.bookingId, input.bookingId),
          isNotNull(passes.checkedAt),
          isNull(passes.cancelledAt),
          lte(passes.ends, Date.now()),
        ),
      )
      .returning({ rating: passes.rating }),
  );
  if (!saved)
    conflict(
      "Only the ticket holder can rate a checked-in show after it ends.",
    );
  return saved;
}
export async function club(ctx: MemberContext, companyId: string) {
  const userId = ctx.user.id;
  const [result] = await query(ctx.db, "club", { companyId, userId }, (db) =>
    db
      .select({
        revision: companies.revision,
        visits: sql<number>`(select count(distinct start) from passes where userId=${userId} and companyId=${companyId} and checkedAt is not null and cancelledAt is null and ends<=${Date.now()})`,
      })
      .from(companies)
      .where(
        and(
          eq(companies.id, companyId),
          eq(companies.published, true),
          sql`json_extract(brand,'$.club')=1`,
        ),
      ),
  );
  return result ?? null;
}
export async function quote(
  ctx: MemberContext,
  companyId: string,
  input: string,
) {
  if (input === memberCode) {
    const member = await club(ctx, companyId);
    if (!member || member.visits < 5)
      conflict("The member rate requires five completed visits at this venue.");
    return { code: input, percent: 10, revision: member.revision, through: "" };
  }
  if (!input.startsWith("G.")) return promo(ctx.db, companyId, input);
  const [gift] = await query(
    ctx.db,
    "giftQuote",
    { companyId, code: input },
    (db) =>
      db
        .select({ percent: gifts.percent, revision: companies.revision })
        .from(gifts)
        .innerJoin(companies, eq(companies.id, gifts.companyId))
        .where(
          and(
            eq(gifts.companyId, companyId),
            eq(gifts.code, input),
            isNull(gifts.voided),
            eq(companies.published, true),
            sql`not exists(select 1 from passes p where p.gift=gifts.code and p.cancelledAt is null)`,
          ),
        ),
  );
  if (!gift) conflict("This gift voucher is unavailable at this venue.");
  return { ...gift, code: input, through: "" };
}
export async function issue(
  ctx: MemberContext,
  companyId: string,
  percent: number,
) {
  await access(ctx, companyId, "owner");
  const row = {
    companyId,
    code:
      "G." + crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    percent,
    issued: Date.now(),
  };
  const [gift] = await query(
    ctx.db,
    "issueGift",
    { ...row, actor: ctx.user.id },
    (db) => db.insert(gifts).values(row).returning({ code: gifts.code }),
  );
  return gift;
}
export async function giftList(ctx: MemberContext, companyId: string) {
  await access(ctx, companyId, "owner");
  return query(ctx.db, "giftList", { companyId, actor: ctx.user.id }, (db) =>
    db
      .select({
        code: gifts.code,
        percent: gifts.percent,
        issued: gifts.issued,
        voided: gifts.voided,
        used: sql<number>`exists(select 1 from passes p where p.gift=gifts.code and p.cancelledAt is null)`,
      })
      .from(gifts)
      .where(eq(gifts.companyId, companyId))
      .orderBy(desc(gifts.issued)),
  );
}
export async function revoke(
  ctx: MemberContext,
  companyId: string,
  code: string,
) {
  await access(ctx, companyId, "owner");
  const [row] = await query(
    ctx.db,
    "voidGift",
    { companyId, actor: ctx.user.id, code },
    (db) =>
      db
        .update(gifts)
        .set({ voided: Date.now() })
        .where(
          and(
            eq(gifts.companyId, companyId),
            eq(gifts.code, code),
            isNull(gifts.voided),
            sql`not exists(select 1 from passes p where p.gift=gifts.code and p.cancelledAt is null)`,
          ),
        )
        .returning({ code: gifts.code }),
  );
  if (!row) conflict("Voucher already used or unavailable.");
  return row;
}
export async function audience(ctx: MemberContext, companyId: string) {
  await access(ctx, companyId, "analyst");
  const [summary] = await query(
    ctx.db,
    "audience",
    { companyId, actor: ctx.user.id },
    (db) =>
      db
        .select({
          customers: sql<number>`count(distinct userId)`,
          visits: sql<number>`count(*)`,
          reviews: sql<number>`count(rating)`,
          average: sql<number | null>`avg(rating)`,
          repeat: sql<number>`(select count(*) from (select userId from passes where companyId=${companyId} and checkedAt is not null and ends<=${Date.now()} group by userId having count(distinct start)>1))`,
          waiting: sql<number>`(select count(*) from waitlist w join halls h on h.id=w.hallId where h.companyId=${companyId} and w.start>${Date.now()})`,
          seats: sql<number>`count(case when feedback='Seats' then 1 end)`,
          sound: sql<number>`count(case when feedback='Sound' then 1 end)`,
          service: sql<number>`count(case when feedback='Service' then 1 end)`,
          cleanliness: sql<number>`count(case when feedback='Cleanliness' then 1 end)`,
          show: sql<number>`count(case when feedback='Show' then 1 end)`,
        })
        .from(passes)
        .where(
          and(
            eq(passes.companyId, companyId),
            isNotNull(passes.checkedAt),
            isNull(passes.cancelledAt),
            lte(passes.ends, Date.now()),
          ),
        ),
  );
  return summary;
}
