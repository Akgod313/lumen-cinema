import { TRPCError } from "@trpc/server";
import { and, asc, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { companies, staff, users, type PublicUser } from "./schema";
import { query, type Store } from "./supabase";

export type Scope = {
  id: string;
  name: string;
  city: string;
  published: boolean;
  slug?: string | null;
  role: "owner" | "manager" | "analyst";
};
export type MemberContext = { db: Store; user: PublicUser };
const view = {
  id: companies.id,
  name: companies.name,
  city: companies.city,
  published: companies.published,
  slug: companies.slug,
};
export async function workspaces({
  db,
  user,
}: MemberContext): Promise<Scope[]> {
  return query(db, "workspaces", { actor: user.id }, (db) =>
    db
      .select({
        ...view,
        role: sql<
          Scope["role"]
        >`case when ${companies.ownerId}=${user.id} or (${companies.id}='lumen' and ${user.role}='admin') then 'owner' else ${staff.role} end`,
      })
      .from(companies)
      .leftJoin(
        staff,
        and(eq(staff.companyId, companies.id), eq(staff.userId, user.id)),
      )
      .where(
        or(
          eq(companies.ownerId, user.id),
          eq(staff.userId, user.id),
          user.role === "admin" ? eq(companies.id, "lumen") : undefined,
        ),
      )
      .orderBy(asc(companies.name)),
  );
}
export function forbidden(): never {
  throw new TRPCError({
    code: "FORBIDDEN",
    message: "You don’t have permission in this workspace.",
  });
}
export async function access(
  ctx: MemberContext,
  companyId: string,
  level: "owner" | "manager" | "analyst",
) {
  const w = (await workspaces(ctx)).find((c) => c.id === companyId);
  if (
    !w ||
    (level === "owner" && w.role !== "owner") ||
    (level === "manager" && w.role === "analyst")
  )
    forbidden();
  return w;
}
export async function publicCompany(db: Store, id: string, slug?: string) {
  const [row] = await query(
    db,
    "publicCompany",
    { companyId: id, slug },
    (db) =>
      db
        .select({
          ...view,
          brand: companies.brand,
          revision: companies.revision,
        })
        .from(companies)
        .where(
          and(
            slug ? eq(companies.slug, slug) : eq(companies.id, id),
            eq(companies.published, true),
          ),
        ),
  );
  if (!row)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This booking page is private or unavailable.",
    });
  return row;
}
export async function createCompany(
  { user, db }: MemberContext,
  input: { name: string; city: string },
) {
  const record = { ...input, id: crypto.randomUUID() };
  const [row] = await query(
    db,
    "createCompany",
    { ...record, actor: user.id },
    (db) =>
      db
        .insert(companies)
        .values({ ...record, ownerId: user.id })
        .returning({ id: companies.id }),
  );
  return row;
}
export async function team(ctx: MemberContext, companyId: string) {
  await access(ctx, companyId, "owner");
  return query(ctx.db, "team", { companyId, actor: ctx.user.id }, (db) =>
    db
      .select({
        id: staff.id,
        role: staff.role,
        label: staff.label,
        expires: staff.expires,
        name: users.name,
      })
      .from(staff)
      .leftJoin(users, eq(users.id, staff.userId))
      .where(eq(staff.companyId, companyId))
      .orderBy(asc(staff.label)),
  );
}
async function hashCode(code: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code),
  );
  return Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
export async function invite(
  ctx: MemberContext,
  input: { companyId: string; role: "manager" | "analyst"; label: string },
) {
  await access(ctx, input.companyId, "owner");
  const code = crypto.randomUUID();
  const record = {
    ...input,
    id: crypto.randomUUID(),
    inviteHash: await hashCode(code),
    expires: Date.now() + 48 * 3600000,
  };
  const [row] = await query(
    ctx.db,
    "invite",
    { ...record, actor: ctx.user.id },
    (db) => db.insert(staff).values(record).returning({ id: staff.id }),
  );
  if (!row) forbidden();
  return { code, expires: record.expires };
}
export async function join(ctx: MemberContext, code: string) {
  const inviteHash = await hashCode(code),
    actor = ctx.user.id;
  const [row] = await query(ctx.db, "join", { inviteHash, actor }, (db) =>
    db
      .update(staff)
      .set({ userId: actor, inviteHash: null })
      .where(
        and(
          eq(staff.inviteHash, inviteHash),
          isNull(staff.userId),
          gt(staff.expires, Date.now()),
          ctx.user.role === "admin" ? ne(staff.companyId, "lumen") : undefined,
          sql`not exists(select 1 from companies c where c.id=staff.companyId and c.ownerId=${actor})`,
          sql`not exists(select 1 from staff other where other.companyId=staff.companyId and other.userId=${actor})`,
        ),
      )
      .returning({ id: staff.companyId }),
  );
  if (!row)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "This code is invalid, expired or already used, or you already belong to this company.",
    });
  return row;
}
export async function revokeAccess(
  ctx: MemberContext,
  input: { companyId: string; id: string },
) {
  await access(ctx, input.companyId, "owner");
  const [row] = await query(
    ctx.db,
    "revokeAccess",
    { ...input, actor: ctx.user.id },
    (db) =>
      db
        .delete(staff)
        .where(
          and(eq(staff.companyId, input.companyId), eq(staff.id, input.id)),
        )
        .returning({ id: staff.id }),
  );
  if (!row) forbidden();
  return row;
}
export async function publish(
  ctx: MemberContext,
  input: { companyId: string; published: boolean },
) {
  await access(ctx, input.companyId, "owner");
  if (input.companyId === "lumen") forbidden();
  const [row] = await query(
    ctx.db,
    "publish",
    { ...input, actor: ctx.user.id },
    (db) =>
      db
        .update(companies)
        .set({ published: input.published })
        .where(
          and(
            eq(companies.id, input.companyId),
            eq(companies.ownerId, ctx.user.id),
            input.published
              ? sql`exists(select 1 from halls where companyId=${input.companyId})`
              : undefined,
          ),
        )
        .returning({ id: companies.id }),
  );
  if (!row)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Add a hall before opening bookings.",
    });
  return row;
}
