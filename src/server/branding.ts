import { TRPCError } from "@trpc/server";
import { and, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import {
  reservedNames,
  deadlines,
  looks,
  tones,
  type Offer,
} from "../lib/brand";
import { showClock } from "../lib/pricing";
import { access, type MemberContext } from "./business";
import { companies } from "./schema";
import { BookingConflict, query, type Store } from "./supabase";

export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(42)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .refine((v) => !reservedNames.includes(v));
export const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{2,23}$/);
const offer = z.object({
  code,
  percent: z.number().int().min(1).max(90),
  through: z.union([z.literal(""), z.iso.date()]),
});
export const settings = z.object({
  slug: slug.nullable(),
  revision: z.number().int().min(0).max(2147483646),
  brand: z.object({
    club: z.boolean().optional(),
    tone: z.enum(tonesKeys()),
    headline: z.string().trim().max(95),
    note: z.string().trim().max(100),
    look: z.enum(looks),
    cutoff: z
      .number()
      .int()
      .refine((v) => deadlines.some((t) => t === v)),
    logo: z
      .string()
      .max(16000)
      .regex(/^(?:data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2})?$/),
  }),
  offers: z
    .array(offer)
    .max(12)
    .refine((items) => new Set(items.map((o) => o.code)).size === items.length),
});
function tonesKeys() {
  return Object.keys(tones) as (keyof typeof tones)[];
}
export async function readBrand(ctx: MemberContext, companyId: string) {
  await access(ctx, companyId, "owner");
  const [data] = await query(
    ctx.db,
    "readBrand",
    { companyId, actor: ctx.user.id },
    (db) =>
      db
        .select({
          slug: companies.slug,
          revision: companies.revision,
          brand: companies.brand,
          offers: companies.offers,
        })
        .from(companies)
        .where(eq(companies.id, companyId)),
  );
  return data;
}
export async function saveBrand(
  ctx: MemberContext,
  companyId: string,
  input: z.infer<typeof settings>,
) {
  await access(ctx, companyId, "owner");
  const { slug, revision, brand, offers } = input;
  try {
    const [saved] = await query(
      ctx.db,
      "saveBrand",
      { companyId, actor: ctx.user.id, slug, revision, brand, offers },
      (db) =>
        db
          .update(companies)
          .set({ slug, brand, offers, revision: revision + 1 })
          .where(
            and(
              eq(companies.id, companyId),
              eq(companies.revision, revision),
              or(
                isNull(companies.slug),
                slug ? eq(companies.slug, slug) : undefined,
              ),
            ),
          )
          .returning({ revision: companies.revision }),
    );
    if (!saved)
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "The settings changed or this address is already set. Reload the editor.",
      });
    return saved;
  } catch (e) {
    if (
      e instanceof BookingConflict ||
      /unique constraint/i.test(String(e) + (e instanceof Error ? e.cause : ""))
    )
      throw new TRPCError({
        code: "CONFLICT",
        message: "That address is taken. Choose another.",
      });
    throw e;
  }
}
export async function promo(db: Store, companyId: string, code: string) {
  const [row] = await query(db, "offer", { companyId, code }, (db) =>
    db
      .select({ offers: companies.offers, revision: companies.revision })
      .from(companies)
      .where(and(eq(companies.id, companyId), eq(companies.published, true))),
  );
  const match = row?.offers?.find((o: Offer) => o.code === code);
  if (!match || (match.through && match.through < showClock(Date.now()).date))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "This code is invalid or has expired for this venue.",
    });
  return { ...match, revision: row.revision };
}
