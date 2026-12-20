import { priceList, ruleError } from "../lib/pricing";
import { planError } from "../lib/seatPlan";
import { initTRPC, TRPCError } from "@trpc/server";
import { and, eq, desc, sql, asc } from "drizzle-orm";
import { z } from "zod";
import { type Store, query, BookingConflict } from "./supabase";
import { admissions, halls, users, type PublicUser } from "./schema";
import { getUser, issue, revoke, checkPassword, passwordHash } from "./auth";
import { schedule } from "./schedule";
import { formats, allSeats, bySeat, type Ticket } from "../lib/catalog";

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
const admin = auth.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Administrator access required.",
    });
  return next();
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
    db.select().from(halls).where(eq(halls.id, input.hallId)),
  );
  const show = schedule(rooms).find((s) => s.start === input.start);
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
  program: t.procedure.query(async ({ ctx }) => {
    const rooms = await query(ctx.db, "rooms", {}, (db) =>
      db.select().from(halls).orderBy(asc(halls.name)),
    );
    const shows = schedule(rooms);
    const counts = await query(ctx.db, "counts", {}, (db) =>
      db
        .select({
          hallId: admissions.hallId,
          start: admissions.start,
          count: sql<number>`count(*)`,
        })
        .from(admissions)
        .where(sql`${admissions.start}>${Date.now()}`)
        .groupBy(admissions.hallId, admissions.start),
    );
    return {
      rooms,
      shows: shows.map((s) => ({
        ...s,
        sold:
          counts.find((c) => c.hallId === s.hall.id && c.start === s.start)
            ?.count ?? 0,
      })),
    };
  }),
  seats: t.procedure.input(showKey).query(async ({ ctx, input }) => {
    await activeShow(ctx.db, input);
    return reserved(ctx.db, input);
  }),
  availability: t.procedure.input(showKey).query(async ({ ctx, input }) => {
    const { hall, start } = await activeShow(ctx.db, input);
    return {
      taken: await reserved(ctx.db, input),
      prices: priceList(hall, start),
      version: hall.pricing?.version ?? 0,
    };
  }),
  book: auth
    .input(
      showKey.extend({
        version: z.number().int().nonnegative().default(0),
        seats: z
          .array(z.string().regex(/^[A-N][1-9][0-9]?$/))
          .min(1)
          .max(10),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { hall, movieId, start } = await activeShow(ctx.db, input);
      const seats = input.seats.sort(bySeat),
        valid = new Set(allSeats(hall));
      if (
        seats.some((s) => !valid.has(s)) ||
        new Set(seats).size !== seats.length
      )
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Choose distinct seats inside this hall.",
        });
      if ((hall.pricing?.version ?? 0) !== input.version)
        conflict("Prices changed. Check the updated total and confirm again.");
      const prices = priceList(hall, start);
      const seatPrices = Object.fromEntries(
        seats.map((id) => [id, prices[id]]),
      );
      const bookingId = crypto
        .randomUUID()
        .replaceAll("-", "")
        .slice(0, 14)
        .toUpperCase();
      const details = {
        bookingId,
        start,
        movieId,
        bookedAt: Date.now(),
        price: seatPrices[seats[0]],
      };
      try {
        await query(
          ctx.db,
          "book",
          {
            ...details,
            hallId: hall.id,
            seats,
            userId: ctx.user.id,
            seatPrices,
            version: input.version,
          },
          (db) =>
            db.insert(admissions).values(
              seats.map((seat) => ({
                ...details,
                // Abort the entire multi-seat INSERT if management changed the quote since the read.
                price: sql`case when (select coalesce(json_extract(pricing,'$.version'),0) from halls where id=${hall.id})=${input.version} then ${seatPrices[seat]} else null end`,
                seat,
                hallId: hall.id,
                userId: ctx.user.id,
              })),
            ),
        );
      } catch (error) {
        const Cause = error instanceof Error ? String(error.cause) : "";
        if (
          /NOT NULL constraint failed: admissions.price/.test(
            String(error) + Cause,
          )
        )
          conflict(
            "Prices changed. Check the updated total and confirm again.",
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
      return { ...details, seats, hall, seatPrices } satisfies Ticket;
    }),
  tickets: auth.query(async ({ ctx }) => {
    const rows = await query(ctx.db, "tickets", { userId: ctx.user.id }, (db) =>
      db
        .select({ ticket: admissions, hall: halls })
        .from(admissions)
        .innerJoin(halls, eq(admissions.hallId, halls.id))
        .where(eq(admissions.userId, ctx.user.id))
        .orderBy(desc(admissions.bookedAt)),
    );
    const grouped = new Map<string, Ticket>();
    for (const { ticket, hall } of rows) {
      const { bookingId, seat, movieId, bookedAt, start, price } = ticket;
      if (!grouped.has(bookingId))
        grouped.set(bookingId, {
          hall,
          bookingId,
          movieId,
          bookedAt,
          start,
          price,
          seats: [],
          seatPrices: {},
        });
      grouped.get(bookingId)!.seats.push(seat);
      grouped.get(bookingId)!.seatPrices[seat] = price;
    }
    return [...grouped.values()].map((g) => ({
      ...g,
      seats: g.seats.sort(bySeat),
    }));
  }),
  admin: t.router({
    overview: admin.query(async ({ ctx }) => {
      const rooms = await query(ctx.db, "rooms", {}, (db) =>
        db.select().from(halls).orderBy(asc(halls.name)),
      );
      const results = await query(
        ctx.db,
        "overview",
        { actor: ctx.user.id },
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
            .groupBy(admissions.hallId, admissions.start, admissions.movieId),
      );
      return { rooms, results, upcoming: schedule(rooms) };
    }),
    breakdown: admin.input(showKey).query(({ ctx, input }) =>
      query(ctx.db, "breakdown", { ...input, actor: ctx.user.id }, (db) =>
        db
          .select({
            seat: admissions.seat,
            name: users.name,
            email: users.email,
            bookedAt: admissions.bookedAt,
            bookingId: admissions.bookingId,
            price: admissions.price,
          })
          .from(admissions)
          .innerJoin(users, eq(admissions.userId, users.id))
          .where(occupied(input))
          .orderBy(desc(admissions.bookedAt)),
      ),
    ),
    setPricing: admin.input(pricingInput).mutation(async ({ ctx, input }) => {
      const [hall] = await query(ctx.db, "rooms", { id: input.id }, (db) =>
        db.select().from(halls).where(eq(halls.id, input.id)),
      );
      if (!hall)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Hall no longer available.",
        });
      const issue = ruleError(hall, input.rules);
      if (issue) throw new TRPCError({ code: "BAD_REQUEST", message: issue });
      const pricing = { rules: input.rules, version: input.version + 1 };
      const result = await query(
        ctx.db,
        "pricing",
        { ...input, actor: ctx.user.id },
        (db) =>
          db
            .update(halls)
            .set({ price: input.price, pricing })
            .where(
              and(
                eq(halls.id, input.id),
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
      const room = { ...input, id: crypto.randomUUID(), rotation: 0 };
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
          { ...input, actor: ctx.user.id },
          (db) =>
            db
              .delete(halls)
              .where(
                and(
                  eq(halls.id, input.id),
                  sql`not exists (select 1 from admissions where hallId=${input.id})`,
                  sql`(select count(*) from halls)>1`,
                ),
              )
              .returning({ id: halls.id }),
        );
        if (!removed.length)
          conflict(
            "Only empty halls can be deleted. At least one hall must remain.",
          );
        return { id: input.id };
      }),
  }),
});
export type AppRouter = typeof appRouter;
