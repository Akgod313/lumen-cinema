import test from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { clerkProfile } from "../src/server/clerk-profile";
import { users } from "../src/server/schema";
import { appRouter, createContext } from "../src/server/router";
import { openTestDatabase } from "../src/server/local";
import { seed } from "../src/server/seed";
import { demoAccounts } from "../src/lib/demo";
import { handler } from "../src/server/http";
import { issue } from "../src/server/auth";

function identity(id: string, emailAddress: string, status = "verified") {
  return async () => ({
    id,
    firstName: "Test",
    lastName: "Patron",
    primaryEmailAddress: { emailAddress, verification: { status } },
    role: "admin",
  });
}

test("Clerk mode ignores Lumen cookies and disables local password procedures even when signed out", async (t) => {
  const { db, close } = openTestDatabase();
  t.after(close);
  await seed(db);
  const token = await issue(db, "admin");
  const client = appRouter.createCaller(
    await createContext(db, token, assert.fail, true, null),
  );
  assert.deepEqual(await client.me(), { user: null, demo: false });
  await assert.rejects(client.login(demoAccounts[1]), { code: "FORBIDDEN" });
  await assert.rejects(client.register({ ...demoAccounts[1], name: "Guest" }), {
    code: "FORBIDDEN",
  });
  await assert.rejects(client.logout(), { code: "FORBIDDEN" });
  const req = new Request("http://localhost/api/trpc/admin.overview", {
    headers: { cookie: "lumen_session=" + token },
  });
  assert.equal((await handler(req, db, true, async () => null)).status, 401);
});

test("Clerk profiles require the authenticated subject and a verified address, with no email-based role inheritance", async (t) => {
  const { db, close } = openTestDatabase();
  t.after(close);
  await seed(db);
  await assert.rejects(
    clerkProfile(db, "a", identity("b", "user@example.test")),
    { code: "FORBIDDEN" },
  );
  await assert.rejects(
    clerkProfile(db, "a", identity("a", "user@example.test", "unverified")),
    { code: "FORBIDDEN" },
  );
  await assert.rejects(
    clerkProfile(db, "a", identity("a", demoAccounts[1].email)),
    { code: "CONFLICT" },
  );
  const [u, v] = await Promise.all(
    [1, 2].map(() => clerkProfile(db, "a", identity("a", "USER@example.test"))),
  );
  assert.deepEqual(u, v);
  assert.deepEqual(u, {
    id: "clerk:a",
    email: "user@example.test",
    name: "Test Patron",
    role: "user",
  });
  await assert.rejects(clerkProfile(db, "b", identity("b", u.email)), {
    code: "CONFLICT",
  });
  await db.update(users).set({ role: "admin" }).where(eq(users.id, u.id));
  assert.equal(
    (await clerkProfile(db, "a", async () => assert.fail())).role,
    "admin",
  );
});

test("verified Clerk subjects own only their own reservations across sessions", async (t) => {
  const { db, close } = openTestDatabase();
  t.after(close);
  await seed(db);
  async function caller(id: string) {
    const u = await clerkProfile(db, id, identity(id, id + "@example.test"));
    return appRouter.createCaller(
      await createContext(db, undefined, assert.fail, false, u),
    );
  }
  const first = await caller("first");
  const show = (await first.program()).shows.find(
    (s) => s.hall.id === "studio",
  )!;
  const ticket = await first.book({
    hallId: show.hall.id,
    start: show.start,
    seats: ["D4"],
  });
  assert.equal(
    (await (await caller("first")).tickets())[0].bookingId,
    ticket.bookingId,
  );
  assert.deepEqual(await (await caller("second")).tickets(), []);
  await assert.rejects(first.admin.overview(), { code: "FORBIDDEN" });
});
