import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { users, type PublicUser } from "./schema";
import type { DB } from "./seed";

type Identity = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  primaryPhoneNumber?: {
    phoneNumber: string;
    verification: { status: string } | null;
  } | null;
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
  const mobile = profile?.primaryPhoneNumber;
  const verifiedEmail =
    primary?.verification?.status === "verified"
      ? primary.emailAddress.trim().toLowerCase()
      : "";
  const verifiedPhone =
    mobile?.verification?.status === "verified" &&
    /^\+[1-9]\d{6,14}$/.test(mobile.phoneNumber)
      ? mobile.phoneNumber
      : "";
  if (
    !profile ||
    profile.id !== subject ||
    (!verifiedEmail && !verifiedPhone)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Verify your email or mobile number with Clerk before booking.",
    });
  }
  // The legacy unique contact column also holds phone-only profile references.
  // Clerk keeps the full number. A recycled number cannot claim another subject's tickets.
  const email =
    verifiedEmail ||
    "mobile:" + verifiedPhone.slice(-4) + ":" + subject.toLowerCase();
  const name = (
    [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() ||
    verifiedEmail.split("@")[0] ||
    "Member"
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
        "This contact belongs to another Lumen profile. Sign out and use the original account.",
    });
  return user;
}
