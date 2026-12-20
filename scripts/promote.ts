// Local operator-only task. There is no API to change a user's role.
import { getDB } from "../src/server/local";
import { users } from "../src/server/schema";
import { eq, and, isNotNull } from "drizzle-orm";
async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Specify the email of a registered local user.");
  const db = await getDB();
  const result = await db
    .update(users)
    .set({ role: "admin" })
    .where(and(eq(users.email, email), isNotNull(users.password)))
    .returning({ email: users.email });
  if (!result.length)
    throw new Error("No registered local account with that email.");
  console.log("Administrator role granted to", email);
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
