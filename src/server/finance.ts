import { TRPCError } from "@trpc/server";
import { and, eq, gt, sql, desc, or, between } from "drizzle-orm";
import { z } from "zod";
import { query } from "./supabase";
import { testPayments as payments, holds, passes } from "./schema";
import type { MemberContext } from "./business";

export const simulation = z
  .object({
    method: z.enum(["UPI", "Card"]),
    decline: z.boolean().default(false),
    expected: z.number().int().nonnegative(),
  })
  .strict();
export const period = z
  .object({
    from: z.number().int().nonnegative(),
    until: z.number().int().positive(),
  })
  .refine(
    ({ from, until }) => until > from && until - from <= 366 * 86400000,
    "Choose up to one year.",
  );
export type Attempt = typeof payments.$inferInsert;

// A declined test attempt leaves the hold untouched. Replays share one record per hold.
export async function decline(
  ctx: MemberContext,
  attempt: Attempt,
  hallId: string,
  start: number,
  seats: string[],
) {
  const userId = ctx.user.id;
  const [row] = await query(
    ctx.db,
    "testDecline",
    { ...attempt, hallId, start, userId, seats },
    (db) =>
      db
        .insert(payments)
        .select(
          db
            .select({
              id: sql<string>`${attempt.id}`.as("id"),
              companyId: sql<string>`${attempt.companyId}`.as("companyId"),
              bookingId: sql<null>`null`.as("bookingId"),
              holdId: holds.id,
              outcome: sql<"decline">`'decline'`.as("outcome"),
              method: sql<"UPI" | "Card">`${attempt.method}`.as("method"),
              amount: sql<number>`${attempt.amount}`.as("amount"),
              at: sql<number>`${attempt.at}`.as("at"),
              title: sql<string>`${attempt.title}`.as("title"),
              hall: sql<string>`${attempt.hall}`.as("hall"),
            })
            .from(holds)
            .where(
              and(
                eq(holds.id, attempt.holdId),
                eq(holds.userId, userId),
                eq(holds.hallId, hallId),
                eq(holds.start, start),
                eq(holds.seats, seats),
                gt(holds.expires, Date.now()),
              ),
            ),
        )
        .onConflictDoNothing()
        .returning({ id: payments.id }),
  );
  if (!row)
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "This hold has expired or already recorded a decline. Check availability before retrying.",
    });
  throw new TRPCError({
    code: "BAD_REQUEST",
    message:
      "Test payment declined. No tickets issued. Retry while your seats are held.",
  });
}

// Cancelled passes retain the original immutable amount, even if the hall is later removed.
export async function finance(
  ctx: MemberContext & { companyId: string },
  range: z.infer<typeof period>,
) {
  const { from, until } = range;
  const rows = await query(
    ctx.db,
    "finance",
    { companyId: ctx.companyId, actor: ctx.user.id, from, until },
    (db) =>
      db
        .select({
          id: payments.id,
          bookingId: payments.bookingId,
          method: payments.method,
          outcome: payments.outcome,
          amount: payments.amount,
          at: payments.at,
          title: payments.title,
          hall: payments.hall,
          refund: passes.cancelledAt,
          allocated: sql<number>`coalesce((select sum(price) from admissions a where a.bookingId=${payments.bookingId}),0)`,
        })
        .from(payments)
        .leftJoin(passes, eq(passes.bookingId, payments.bookingId))
        .where(
          and(
            eq(payments.companyId, ctx.companyId),
            or(
              between(payments.at, from, until - 1),
              between(passes.cancelledAt, from, until - 1),
            ),
          ),
        )
        .orderBy(desc(payments.at)),
  );
  return rows
    .flatMap(({ refund, allocated, ...row }) => {
      const matched =
        allocated === (row.outcome === "sale" && !refund ? row.amount : 0);
      return [
        ...(row.at >= from && row.at < until ? [{ ...row, matched }] : []),
        ...(refund && refund >= from && refund < until
          ? [
              {
                ...row,
                matched,
                id: "R-" + row.id,
                at: refund,
                outcome: "refund" as const,
              },
            ]
          : []),
      ];
    })
    .sort((a, b) => b.at - a.at);
}
