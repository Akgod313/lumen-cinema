import * as operations from "./operations";
import * as engagement from "./engagement";
import { giftLabel } from "../lib/engagement";
import * as branding from "./branding";
import { deadline, afterDiscount, type Terms } from "../lib/brand";
import * as finance from "./finance";
import { testPayments } from "./schema";
import { filmById } from "../lib/catalog";
import * as entry from "./entry";
import * as business from "./business";
import { priceList, ruleError, showClock, slots } from "../lib/pricing";
import { planError } from "../lib/seatPlan";
import { initTRPC, TRPCError } from "@trpc/server";
import { and, eq, desc, sql, asc } from "drizzle-orm";
import { z } from "zod";
import { type Store, query, BookingConflict } from "./supabase";
import {
  admissions,
  passes,
  holds,
  companies,
  halls,
  users,
  type PublicUser,
} from "./schema";
import { getUser, issue, revoke, checkPassword, passwordHash } from "./auth";
import * as programming from "./events";
import { categoryPrices } from "../lib/events";

import { formats, type Ticket } from "../lib/catalog";

export async function createContext(
  db: Store,
  token: string | undefined,
  setToken: (value: string) => void,
  demo: boolean,
  clerkUser?: PublicUser | null,
) {
  // A signed-out Clerk visitor must never fall back to a Lumen cookie.
  if (clerkUser !== undefined)
    return {
      db,
      user: clerkUser,
      token: undefined,
      setToken,
      demo: false,
      clerk: true,
    };
  return {
    db,
    user: await getUser(db, token, demo),
    token,
    setToken,
    demo,
    clerk: false,
  };
}
const t = initTRPC.context<Awaited<ReturnType<typeof createContext>>>().create({
  isDev: false,
  errorFormatter({ shape, error }) {
    return error.code === "INTERNAL_SERVER_ERROR"
      ? { ...shape, message: "Something went wrong. Please try again." }
      : shape;
  },
});
const auth = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Sign in to continue.",
    });
  return next({ ctx: { user: ctx.user } });
});
const companyId = z.union([z.literal("lumen"), z.string().uuid()]);
const scope = z.object({ companyId: companyId.optional() });
const changeScope = z.object({ companyId });
const admin = auth.input(scope).use(async ({ ctx, input, next }) => {
  const id = input.companyId ?? "lumen";
  if (!input.companyId && ctx.user.role !== "admin") business.forbidden();
  await business.access(ctx, id, "manager");
  return next({ ctx: { companyId: id } });
});
const passwordAuth = t.procedure.use(({ ctx, next }) => {
  if (ctx.clerk)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Use Clerk to manage your session.",
    });
  return next();
});
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(180),
  password: z.string().min(8).max(128),
});
const showKey = z.object({
  hallId: z.string().min(1).max(64),
  start: z.number().int().positive(),
  performanceId: z.string().uuid().optional(),
});
const hallInput = z.object({
  name: z.string().trim().min(2).max(55),
  rows: z.number().int().min(3).max(14),
  cols: z.number().int().min(4).max(40),
  layout: z
    .array(
      z
        .array(
          z.tuple([
            z.number().int().min(0).max(6000),
            z.number().int().min(0).max(4000),
          ]),
        )
        .min(1)
        .max(40),
    )
    .min(3)
    .max(14)
    .optional(),
  format: z.enum(formats),
  price: z.number().int().min(50).max(5000),
});
const occupied = (input: z.infer<typeof showKey>) =>
  and(eq(admissions.hallId, input.hallId), eq(admissions.start, input.start));
function conflict(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}
async function activeShow(db: Store, input: z.infer<typeof showKey>) {
  const rooms = await query(db, "rooms", { id: input.hallId }, (db) =>
    db
      .select()
      .from(halls)
      .where(
        and(
          eq(halls.id, input.hallId),
          sql`exists(select 1 from companies c where c.id=halls.companyId and c.published=1)`,
        ),
      ),
  );
  const entries = rooms.length
    ? await programming.calendar(
        db,
        rooms[0].companyId,
        undefined,
        input.hallId,
      )
    : [];
  const legacy =
    rooms[0]?.companyId === "lumen" &&
    entries.length &&
    !input.performanceId &&
    (await reserved(db, input)).length;
  const show = programming
    .upcoming(rooms, entries, legacy ? [input] : [])
    .find(
      (s) => s.start === input.start && s.performanceId === input.performanceId,
    );
  if (!show)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This show is no longer available. Choose another showtime.",
    });
  return show;
}
async function reserved(db: Store, input: z.infer<typeof showKey>) {
  return (
    await query(db, "seats", input, (db) =>
      db
        .select({ seat: admissions.seat })
        .from(admissions)
        .where(occupied(input)),
    )
  ).map((row) => row.seat);
}
const amount = z.number().int().min(50).max(5000);
const pricingInput = z.object({
  id: showKey.shape.hallId,
  price: amount,
  version: z.number().int().min(0).max(2147483646),
  rules: z
    .array(
      z.object({
        target: z.string().regex(/^(?:\*|[A-N](?:[1-9]|[1-3]\d|40)?)$/),
        day: z.string().min(1).max(10),
        time: z.string().min(1).max(5),
        price: amount,
      }),
    )
    .max(600),
});
export const appRouter = t.router({
  me: t.procedure.query(({ ctx }) => ({ user: ctx.user, demo: ctx.demo })),
  login: passwordAuth.input(credentials).mutation(async ({ ctx, input }) => {
    const [account] = await query(
      ctx.db,
      "account",
      { email: input.email },
      (db) => db.select().from(users).where(eq(users.email, input.email)),
    );
    if (!account || !(await checkPassword(account, input.password, ctx.demo)))
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "Email or password is incorrect.",
      });
    ctx.setToken(await issue(ctx.db, account.id, ctx.token));
    const { id, email, name, role } = account;
    return { id, email, name, role };
  }),
  register: passwordAuth
    .input(credentials.extend({ name: z.string().trim().min(2).max(50) }))
    .mutation(async ({ ctx, input }) => {
      const user: PublicUser = {
        name: input.name,
        id: crypto.randomUUID(),
        email: input.email,
        role: "user",
      };
      const record = { ...user, password: await passwordHash(input.password) };
      const result = await query(ctx.db, "register", record, (db) =>
        db
          .insert(users)
          .values(record)
          .onConflictDoNothing()
          .returning({ id: users.id }),
      );
      if (!result.length) conflict("This email is already registered.");
      ctx.setToken(await issue(ctx.db, user.id, ctx.token));
      return user;
    }),
  logout: passwordAuth.mutation(async ({ ctx }) => {
    await revoke(ctx.db, ctx.token);
    ctx.setToken("");
  }),
  business: t.router({
    readBrand: auth
      .input(changeScope)
      .query(({ ctx, input }) => branding.readBrand(ctx, input.companyId)),
    saveBrand: auth
      .input(changeScope.extend({ settings: branding.settings }))
      .mutation(({ ctx, input }) =>
        branding.saveBrand(ctx, input.companyId, input.settings),
      ),
    issueGift: auth
      .input(changeScope.extend({ percent: z.number().int().min(1).max(90) }))
      .mutation(({ ctx, input }) =>
        engagement.issue(ctx, input.companyId, input.percent),
      ),
    gifts: auth
      .input(changeScope)
      .query(({ ctx, input }) => engagement.giftList(ctx, input.companyId)),
    voidGift: auth
      .input(changeScope.extend({ code: engagement.giftCode }))
      .mutation(({ ctx, input }) =>
        engagement.revoke(ctx, input.companyId, input.code),
      ),
    list: auth.query(({ ctx }) => business.workspaces(ctx)),
    create: auth
      .input(
        z.object({
          name: z.string().trim().min(2).max(60),
          city: z.string().trim().min(2).max(55),
        }),
      )
      .mutation(({ ctx, input }) => business.createCompany(ctx, input)),
    team: auth
      .input(changeScope)
      .query(({ ctx, input }) => business.team(ctx, input.companyId)),
    invite: auth
      .input(
        changeScope.extend({
          role: z.enum(["manager", "analyst"]),
          label: z.string().trim().min(2).max(55),
        }),
      )
      .mutation(({ ctx, input }) => business.invite(ctx, input)),
    join: auth
      .input(z.object({ code: z.string().trim().uuid() }))
      .mutation(({ ctx, input }) => business.join(ctx, input.code)),
    revoke: auth
      .input(changeScope.extend({ id: z.string().uuid() }))
      .mutation(({ ctx, input }) => business.revokeAccess(ctx, input)),
    publish: auth
      .input(changeScope.extend({ published: z.boolean() }))
      .mutation(({ ctx, input }) => business.publish(ctx, input)),
  }),
  ticketUpdates: auth
    .input(entry.bookingKey)
    .query(({ ctx, input }) => operations.thread(ctx, input.bookingId)),
  askVenue: auth
    .input(operations.note)
    .mutation(({ ctx, input }) => operations.writeNote(ctx, input)),
  readUpdates: auth
    .input(operations.receipt)
    .mutation(({ ctx, input }) => operations.read(ctx, input)),
  inbox: auth.query(({ ctx }) => engagement.inbox(ctx)),
  waitJoin: auth
    .input(showKey)
    .mutation(async ({ ctx, input }) =>
      engagement.join(ctx, await activeShow(ctx.db, input)),
    ),
  waitLeave: auth
    .input(showKey)
    .mutation(({ ctx, input }) => engagement.leave(ctx, input)),
  rate: auth
    .input(engagement.feedback)
    .mutation(({ ctx, input }) => engagement.rate(ctx, input)),
  club: auth
    .input(changeScope)
    .query(({ ctx, input }) => engagement.club(ctx, input.companyId)),
  promo: auth
    .input(changeScope.extend({ code: engagement.offerCode }))
    .mutation(({ ctx, input }) =>
      engagement.quote(ctx, input.companyId, input.code),
    ),
  program: t.procedure
    .input(scope.extend({ slug: branding.slug.optional() }).optional())
    .query(async ({ ctx, input }) => {
      const company = await business.publicCompany(
        ctx.db,
        input?.companyId ?? "lumen",
        input?.slug,
      );
      const companyId = company.id;
      const rooms = await query(ctx.db, "rooms", { companyId }, (db) =>
        db
          .select()
          .from(halls)
          .where(eq(halls.companyId, companyId))
          .orderBy(asc(halls.name)),
      );
      const entries = await programming.calendar(ctx.db, companyId);
      const counts = await query(
        ctx.db,
        "counts",
        { companyId, includeHeld: true, userId: ctx.user?.id },
        (db) =>
          db
            .select({
              hallId: admissions.hallId,
              start: admissions.start,
              count: sql<number>`count(*)`,
              held: sql<number>`0`,
            })
            .from(admissions)
            .innerJoin(halls, eq(halls.id, admissions.hallId))
            .where(
              and(
                eq(halls.companyId, companyId),
                sql`${admissions.start}>${Date.now()}`,
              ),
            )
            .groupBy(admissions.hallId, admissions.start)
            .unionAll(
              db
                .select({
                  hallId: holds.hallId,
                  start: holds.start,
                  count: sql<number>`0`,
                  held: sql<number>`sum(json_array_length(${holds.seats}))`,
                })
                .from(holds)
                .innerJoin(halls, eq(halls.id, holds.hallId))
                .where(
                  and(
                    eq(halls.companyId, companyId),
                    sql`${holds.expires}>${Date.now()}`,
                    ctx.user ? sql`${holds.userId}<>${ctx.user.id}` : undefined,
                  ),
                )
                .groupBy(holds.hallId, holds.start),
            ),
      );
      const sales = counts.filter((c) => c.count > 0),
        locks = counts.filter((c) => c.held > 0);
      const shows = programming.upcoming(rooms, entries, sales);
      return {
        rooms,
        company,
        shows: shows.map((s) => ({
          ...s,
          held:
            locks.find((c) => c.hallId === s.hall.id && c.start === s.start)
              ?.held ?? 0,
          sold:
            sales.find((c) => c.hallId === s.hall.id && c.start === s.start)
              ?.count ?? 0,
        })),
      };
    }),
  seats: t.procedure.input(showKey).query(async ({ ctx, input }) => {
    await activeShow(ctx.db, input);
    return reserved(ctx.db, input);
  }),
  hold: auth
    .input(showKey.extend({ seats: entry.seatSet }))
    .mutation(async ({ ctx, input }) =>
      entry.reserve(ctx, input, await activeShow(ctx.db, input)),
    ),
  release: auth
    .input(z.object({ id: z.string().uuid() }))
    .mutation(({ ctx, input }) => entry.release(ctx, input.id)),
  availability: t.procedure.input(showKey).query(async ({ ctx, input }) => {
    const { hall, start } = await activeShow(ctx.db, input);
    return {
      taken: await reserved(ctx.db, input),
      ...(await entry.availability(ctx.db, input, ctx.user?.id)),
      prices: priceList(hall, start),
      version: hall.pricing?.version ?? 0,
    };
  }),
  book: auth
    .input(
      showKey.extend({
        category: z.string().trim().min(1).max(32).optional(),
        version: z.number().int().nonnegative().default(0),
        seats: entry.seatSet,
        holdId: z.string().uuid().optional(),
        simulation: finance.simulation.optional(),
        revision: z.number().int().nonnegative().default(0),
        promo: engagement.offerCode.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { hall, movieId, start, film, tiers } = await activeShow(
        ctx.db,
        input,
      );
      const tier = tiers?.find((t) => t.name === input.category);
      if ((tiers && !tier) || (!tiers && input.category))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Choose a valid ticket category.",
        });
      const company = await business.publicCompany(
        ctx.db,
        hall.companyId ?? "lumen",
      );
      if (company.revision !== input.revision)
        conflict("The venue updated its terms. Review them and confirm again.");
      const offer = input.promo
        ? await engagement.quote(ctx, company.id, input.promo)
        : undefined;
      if (offer && offer.revision !== company.revision)
        conflict("This offer changed. Apply the code again.");
      const seats = entry.checkSeats(hall, input.seats);
      if ((hall.pricing?.version ?? 0) !== input.version)
        conflict("Prices changed. Check the updated total and confirm again.");
      const prices = categoryPrices(priceList(hall, start), tier);
      const seatPrices = Object.fromEntries(
        seats.map((id) => [id, afterDiscount(prices[id], offer?.percent ?? 0)]),
      );
      const bookingId = crypto
        .randomUUID()
        .replaceAll("-", "")
        .slice(0, 14)
        .toUpperCase();
      const details = {
        bookingId,
        category: tier?.name ?? null,
        start,
        movieId,
        bookedAt: Date.now(),
        price: seatPrices[seats[0]],
      };
      const total = Object.values(seatPrices).reduce((a, b) => a + b, 0);
      const gift = offer?.code.startsWith("G.") ? offer.code : null;
      const terms: Terms | undefined =
        company.brand || offer
          ? {
              brand: company.brand ?? undefined,
              until: deadline(start, company.brand?.cutoff ?? 0),
              ...(offer
                ? {
                    promo: giftLabel(offer.code),
                    discount:
                      seats.reduce((n, id) => n + prices[id], 0) - total,
                  }
                : {}),
            }
          : undefined;
      if (
        input.simulation &&
        (!input.holdId || input.simulation.expected !== total)
      )
        conflict(
          "Hold the seats and review the latest total before testing payment.",
        );
      const attempt: finance.Attempt | undefined = input.simulation
        ? {
            companyId: company.id,
            bookingId: input.simulation.decline ? null : bookingId,
            holdId: input.holdId!,
            id: crypto.randomUUID(),
            outcome: input.simulation.decline ? "decline" : "sale",
            method: input.simulation.method,
            amount: total,
            at: details.bookedAt,
            title: (film ?? filmById(movieId)).title,
            hall: hall.name,
          }
        : undefined;
      if (attempt?.outcome === "decline")
        await finance.decline(ctx, attempt, hall.id, start, seats);
      const unchanged = entry.currentShow(input, movieId),
        available = entry.available(input, seats, ctx.user.id, input.holdId);
      try {
        await query(
          ctx.db,
          "book",
          {
            ...details,
            attempt,
            revision: company.revision,
            promo: offer?.code,
            holdId: input.holdId,
            performanceId: input.performanceId,
            hallId: hall.id,
            seats,
            userId: ctx.user.id,
            seatPrices,
            version: input.version,
          },
          async (db) => {
            const insert = db.insert(admissions).values(
              seats.map((seat) => ({
                ...details,
                // Abort the entire multi-seat INSERT if management changed the quote since the read.
                price: sql`case when ${available} and ${unchanged} and (select coalesce(json_extract(pricing,'$.version'),0) from halls where id=${hall.id} and exists(select 1 from companies c where c.id=halls.companyId and c.published=1 and c.revision=${company.revision}))=${input.version} then ${seatPrices[seat]} else null end`,
                seat,
                hallId: hall.id,
                userId: ctx.user.id,
              })),
            );
            if (terms) {
              const stamp = db
                .update(passes)
                .set({ terms, gift })
                .where(eq(passes.bookingId, bookingId));
              if (attempt)
                await db.batch([
                  insert,
                  stamp,
                  db.insert(testPayments).values(attempt),
                ]);
              else await db.batch([insert, stamp]);
            } else if (attempt)
              await db.batch([insert, db.insert(testPayments).values(attempt)]);
            else await insert;
          },
        );
      } catch (error) {
        const Cause = error instanceof Error ? String(error.cause) : "";
        if (gift && /Invalid gift|passes.gift/i.test(String(error) + Cause))
          conflict("This gift voucher is no longer available.");
        if (
          /NOT NULL constraint failed: admissions.price/.test(
            String(error) + Cause,
          )
        )
          conflict(
            "The hold, seats or prices changed. Review availability and try again.",
          );
        if (
          error instanceof BookingConflict ||
          /UNIQUE constraint|FOREIGN KEY|SQLITE_CONSTRAINT/i.test(
            String(error) + Cause,
          )
        )
          conflict(
            "A seat was just taken or the hall changed. No tickets were booked. Review your selection.",
          );
        throw error;
      }
      return {
        ...details,
        terms,
        ...(attempt
          ? {
              payment: {
                id: attempt.id,
                method: attempt.method,
                amount: total,
              },
            }
          : {}),
        film,
        seats,
        hall,
        seatPrices,
        venue: { name: company.name, city: company.city },
      } satisfies Ticket;
    }),
  tickets: auth.query(({ ctx }) => entry.history(ctx)),
  cancel: auth
    .input(entry.bookingKey)
    .mutation(({ ctx, input }) => entry.cancel(ctx, input.bookingId)),
  admin: t.router({
    desk: admin.query(({ ctx }) => operations.desk(ctx, ctx.companyId)),
    conversation: admin
      .input(entry.bookingKey)
      .query(({ ctx, input }) =>
        operations.thread(ctx, input.bookingId, ctx.companyId),
      ),
    respond: admin
      .input(operations.reply)
      .mutation(({ ctx, input }) =>
        operations.writeNote(ctx, input, ctx.companyId, input.resolve),
      ),
    audit: auth
      .input(changeScope.merge(operations.page))
      .query(({ ctx, input }) =>
        operations.journal(ctx, input.companyId, input.before),
      ),
    audience: auth
      .input(changeScope)
      .query(({ ctx, input }) => engagement.audience(ctx, input.companyId)),
    finance: admin
      .input(finance.period)
      .query(({ ctx, input }) =>
        finance.finance(ctx, { from: input.from, until: input.until }),
      ),
    inspectPass: admin
      .input(entry.passKey)
      .mutation(({ ctx, input }) => entry.inspect(ctx, input.code)),
    admit: admin
      .input(entry.passKey)
      .mutation(({ ctx, input }) => entry.admit(ctx, input.code)),
    cancel: admin
      .input(entry.bookingKey)
      .mutation(({ ctx, input }) =>
        entry.cancel(ctx, input.bookingId, ctx.companyId),
      ),
    saveEvent: admin
      .input(programming.draft)
      .mutation(({ ctx, input }) => programming.save(ctx, input)),
    discardEvent: admin
      .input(programming.byId)
      .mutation(({ ctx, input }) => programming.discard(ctx, input)),
    scheduleEvent: admin
      .input(programming.slot)
      .mutation(({ ctx, input }) => programming.scheduleEvent(ctx, input)),
    unschedule: admin
      .input(programming.byId)
      .mutation(({ ctx, input }) => programming.unschedule(ctx, input)),
    overview: auth.input(scope.optional()).query(async ({ ctx, input }) => {
      const companyId = input?.companyId ?? "lumen";
      if (!input?.companyId && ctx.user.role !== "admin") business.forbidden();
      const workspace = await business.access(ctx, companyId, "analyst");
      const rooms = await query(
        ctx.db,
        "managedRooms",
        { companyId, actor: ctx.user.id },
        (db) =>
          db
            .select()
            .from(halls)
            .where(eq(halls.companyId, companyId))
            .orderBy(asc(halls.name)),
      );
      const results = await query(
        ctx.db,
        "overview",
        { actor: ctx.user.id, companyId, includeEvents: true },
        (db) =>
          db
            .select({
              hallId: admissions.hallId,
              movieId: admissions.movieId,
              start: admissions.start,
              count: sql<number>`count(*)`,
              bookings: sql<number>`count(distinct ${admissions.bookingId})`,
              revenue: sql<number>`sum(${admissions.price})`,
            })
            .from(admissions)
            .innerJoin(halls, eq(halls.id, admissions.hallId))
            .where(eq(halls.companyId, companyId))
            .groupBy(admissions.hallId, admissions.start, admissions.movieId),
      );
      const entries = await programming.calendar(
        ctx.db,
        companyId,
        ctx.user.id,
      );
      const library =
        workspace.role === "analyst"
          ? []
          : await programming.library({ ...ctx, companyId });
      return {
        rooms,
        results,
        library,
        scheduledIds: [...new Set(entries.map((e) => e.slot.eventId))],
        manualHalls: [...new Set(entries.map((e) => e.slot.hallId))],
        upcoming: programming.upcoming(rooms, entries, results),
      };
    }),
    breakdown: admin.input(showKey).query(({ ctx, input }) =>
      query(
        ctx.db,
        "breakdown",
        { ...input, actor: ctx.user.id, companyId: ctx.companyId },
        (db) =>
          db
            .select({
              seat: admissions.seat,
              category: admissions.category,
              checkedAt: passes.checkedAt,
              name: ctx.companyId === "lumen" ? users.name : sql<string>`''`,
              email: ctx.companyId === "lumen" ? users.email : sql<string>`''`,
              bookedAt: admissions.bookedAt,
              bookingId: admissions.bookingId,
              price: admissions.price,
            })
            .from(admissions)
            .innerJoin(users, eq(admissions.userId, users.id))
            .innerJoin(passes, eq(passes.bookingId, admissions.bookingId))
            .innerJoin(halls, eq(halls.id, admissions.hallId))
            .where(and(occupied(input), eq(halls.companyId, ctx.companyId)))
            .orderBy(desc(admissions.bookedAt)),
      ),
    ),
    setPricing: admin.input(pricingInput).mutation(async ({ ctx, input }) => {
      const [hall] = await query(
        ctx.db,
        "managedRooms",
        { id: input.id, companyId: ctx.companyId, actor: ctx.user.id },
        (db) =>
          db
            .select()
            .from(halls)
            .where(
              and(eq(halls.id, input.id), eq(halls.companyId, ctx.companyId)),
            ),
      );
      if (!hall)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Hall no longer available.",
        });
      const extra = input.rules.some(
        (r) => r.time !== "*" && !slots.some((t) => t === r.time),
      )
        ? await programming.calendar(
            ctx.db,
            ctx.companyId,
            ctx.user.id,
            hall.id,
          )
        : [];
      const issue = ruleError(
        hall,
        input.rules,
        extra.map((e) => showClock(e.slot.start).time),
      );
      if (issue) throw new TRPCError({ code: "BAD_REQUEST", message: issue });
      const pricing = { rules: input.rules, version: input.version + 1 };
      const result = await query(
        ctx.db,
        "pricing",
        { ...input, actor: ctx.user.id, companyId: ctx.companyId },
        (db) =>
          db
            .update(halls)
            .set({ price: input.price, pricing })
            .where(
              and(
                eq(halls.id, input.id),
                eq(halls.companyId, ctx.companyId),
                sql`coalesce(json_extract(${halls.pricing},'$.version'),0)=${input.version}`,
              ),
            )
            .returning({ id: halls.id }),
      );
      if (!result.length)
        conflict(
          "Prices have changed since you opened this editor. Reopen pricing to see the latest changes.",
        );
      return pricing.version;
    }),
    add: admin.input(hallInput).mutation(async ({ ctx, input }) => {
      const problem = planError(input);
      if (problem)
        throw new TRPCError({ code: "BAD_REQUEST", message: problem });
      const room = {
        ...input,
        companyId: ctx.companyId,
        id: crypto.randomUUID(),
        rotation: 0,
      };
      const result = await query(
        ctx.db,
        "add",
        { ...room, actor: ctx.user.id },
        (db) =>
          db
            .insert(halls)
            .values(room)
            .onConflictDoNothing()
            .returning({ id: halls.id }),
      );
      if (!result.length) conflict("A hall with this name already exists.");
      return room;
    }),
    remove: admin
      .input(z.object({ id: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        const removed = await query(
          ctx.db,
          "remove",
          { ...input, actor: ctx.user.id, companyId: ctx.companyId },
          (db) =>
            db
              .delete(halls)
              .where(
                and(
                  eq(halls.id, input.id),
                  eq(halls.companyId, ctx.companyId),
                  sql`not exists (select 1 from admissions where hallId=${input.id})`,
                  sql`not exists (select 1 from performances where hallId=${input.id})`,
                  sql`not exists(select 1 from holds where hallId=${input.id} and expires>${Date.now()})`,
                  sql`(select count(*) from halls where companyId=${ctx.companyId})>1`,
                ),
              )
              .returning({ id: halls.id }),
        );
        if (!removed.length)
          conflict(
            "Remove scheduled shows before deleting an empty hall. At least one hall must remain.",
          );
        return { id: input.id };
      }),
  }),
});
export type AppRouter = typeof appRouter;
