// Local operator-only. Validate the current primary address against Clerk
// before granting a role, even if the stored contact address is out of date.
import { createClerkClient } from "@clerk/backend";
import { eq, and } from "drizzle-orm";
import { usesClerk } from "../src/server/auth-mode";
import { getDB, clerkDatabase } from "../src/server/local";
import { users } from "../src/server/schema";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !usesClerk())
    throw new Error("Provide a verified email in Clerk development mode.");
  const db = await getDB(clerkDatabase);
  const [account] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (!account?.id.startsWith("clerk:user_"))
    throw new Error("Sign into local Lumen with Clerk first.");
  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  const profile = await clerk.users.getUser(account.id.slice("clerk:".length));
  const primary = profile.primaryEmailAddress;
  if (
    !primary ||
    primary.verification?.status !== "verified" ||
    primary.emailAddress.toLowerCase() !== email ||
    profile.banned ||
    profile.locked
  )
    throw new Error("The current Clerk account is not eligible.");
  const result = await db
    .update(users)
    .set({ role: "admin" })
    .where(and(eq(users.email, email), eq(users.id, account.id)))
    .returning({ role: users.role });
  if (result.length !== 1)
    throw new Error("Local profile changed. Retry after signing in.");
  console.log("Verified Clerk profile granted local administrator access.");
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
