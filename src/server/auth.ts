import { and, eq, gt, lt } from "drizzle-orm";
import { sessions, users, type PublicUser } from "./schema";
import { type Store, query } from "./supabase";
import { demoAccounts } from "../lib/demo";

const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (data: ArrayBuffer) =>
  Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
const digest = async (text: string) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(text)));
export const cookieName = "lumen_session";
export const maxAge = 60 * 60 * 24 * 7;

export async function passwordHash(
  password: string,
  salt: string = crypto.randomUUID(),
) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: bytes(salt), iterations: 100000, hash: "SHA-256" },
    key,
    256,
  );
  return salt + ":" + hex(hash);
}
function same(a: string, b: string) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++)
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
export async function checkPassword(
  user: typeof users.$inferSelect,
  password: string,
  demo: boolean,
) {
  if (user.password)
    return same(
      user.password,
      await passwordHash(password, user.password.split(":")[0]),
    );
  if (!demo) return false;
  const account = demoAccounts.find((a) => a.email === user.email);
  return Boolean(account && same(account.password, password));
}
export async function getUser(
  db: Store,
  token: string | undefined,
  demo: boolean,
): Promise<PublicUser | null> {
  if (!token) return null;
  const key = await digest(token);
  const [user] = await query(db, "session", { key }, (db) =>
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.key, key), gt(sessions.expires, Date.now()))),
  );
  return user && (demo || !["demo", "admin"].includes(user.id)) ? user : null;
}
export async function issue(db: Store, id: string, previous?: string) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await revoke(db, previous);
  const record = {
    key: await digest(token),
    userId: id,
    expires: Date.now() + maxAge * 1000,
  };
  await query(db, "issue", record, async (db) => {
    await db.delete(sessions).where(lt(sessions.expires, Date.now()));
    await db.insert(sessions).values(record);
  });
  return token;
}
export async function revoke(db: Store, token?: string) {
  if (!token) return;
  const key = await digest(token);
  await query(db, "revoke", { key }, (db) =>
    db.delete(sessions).where(eq(sessions.key, key)),
  );
}
