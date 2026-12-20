import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { users, type PublicUser } from "./schema";
import type { DB } from "./seed";

type Identity = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddress: {
    emailAddress: string;
    verification: { status: string } | null;
  } | null;
};

// Called only with the result of Clerk's server-side session check.
// Use the subject for ownership. An email match never links an old account.
export async function clerkProfile(
  db: DB,
  subject: string,
  getIdentity: () => Promise<Identity | null>,
): Promise<PublicUser> {
  const id = "clerk:" + subject;
  const lookup = async () =>
    (
      await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
        })
        .from(users)
        .where(eq(users.id, id))
    )[0];
  const existing = await lookup();
  if (existing) return existing;
  const profile = await getIdentity();
  const primary = profile?.primaryEmailAddress;
  if (
    !profile ||
    profile.id !== subject ||
    !primary?.emailAddress ||
    primary.verification?.status !== "verified"
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Verify your primary email with Clerk before booking.",
    });
  }
  const email = primary.emailAddress.trim().toLowerCase();
  const name = (
    [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() ||
    email.split("@")[0]
  ).slice(0, 50);
  await db
    .insert(users)
    .values({ id, name, email, role: "user" })
    .onConflictDoNothing();
  const user = await lookup();
  if (!user)
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "This email belongs to another Lumen profile. Sign out and use the original account.",
    });
  return user;
}
