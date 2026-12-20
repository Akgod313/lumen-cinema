import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTestDatabase } from "../src/server/local";
import { seed, type DB } from "../src/server/seed";
import { appRouter, createContext } from "../src/server/router";
import { demoAccounts } from "../src/lib/demo";
import { getUser } from "../src/server/auth";
import { handler } from "../src/server/http";
import { roomGeometry, sightline } from "../src/components/theatre/layout";
import { SeatCamera } from "../src/components/theatre/camera";

async function caller(db: DB, account?: number) {
  let token = "";
  const ctx = () => createContext(db, token, (t) => (token = t), true);
  const guest = appRouter.createCaller(await ctx());
  if (account !== undefined) await guest.login(demoAccounts[account]);
  const client = appRouter.createCaller(await ctx());
  return { guest, client, token };
}
async function setup() {
  const { db, close } = openTestDatabase();
  await seed(db);
  const { guest, client: user } = await caller(db, 0);
  const { client: admin } = await caller(db, 1);
  const show = (await guest.program()).shows.find(
    (s) => s.hall.id === "studio",
  )!;
  return {
    db,
    close,
    user,
    admin,
    guest,
    show,
    key: { hallId: show.hall.id, start: show.start },
  };
}
test("guests and regular accounts cannot read admin data or change halls", async (t) => {
  const { user, guest, key, close } = await setup();
  t.after(close);
  await assert.rejects(guest.book({ ...key, seats: ["B1"] }), {
    code: "UNAUTHORIZED",
  });
  await assert.rejects(guest.admin.overview(), { code: "UNAUTHORIZED" });
  await assert.rejects(user.admin.overview(), { code: "FORBIDDEN" });
  await assert.rejects(user.admin.breakdown(key), { code: "FORBIDDEN" });
  await assert.rejects(user.admin.remove({ id: "studio" }), {
    code: "FORBIDDEN",
  });
  await assert.rejects(
    user.admin.add({
      name: "Other",
      rows: 4,
      cols: 5,
      format: "IMAX",
      price: 200,
    }),
    { code: "FORBIDDEN" },
  );
});
test("public mode rejects both demo logins and previously issued demo sessions", async (t) => {
  const { db, close } = await setup();
  t.after(close);
  for (const [index, account] of demoAccounts.entries()) {
    const { token } = await caller(db, index);
    const ctx = await createContext(db, token, () => {}, false);
    const client = appRouter.createCaller(ctx);
    assert.deepEqual(await client.me(), { user: null, demo: false });
    await assert.rejects(client.login(account), { code: "UNAUTHORIZED" });
    await assert.rejects(client.admin.overview(), { code: "UNAUTHORIZED" });
  }
});
test("registration always grants user access and logout invalidates its session", async (t) => {
  const { db, close } = await setup();
  t.after(close);
  let token = "";
  const creds = {
    name: "Test guest",
    email: "tester@example.test",
    password: "NewPassword1!",
    role: "admin",
  };
  const guest = appRouter.createCaller(
    await createContext(db, undefined, (x) => (token = x), false),
  );
  const u = await guest.register(creds);
  assert.equal(u.role, "user");
  assert.equal((await getUser(db, token, false))?.id, u.id);
  await assert.rejects(guest.login(demoAccounts[1]), { code: "UNAUTHORIZED" });
  await assert.rejects(guest.login({ ...creds, password: "wrong-password" }), {
    code: "UNAUTHORIZED",
  });
  await guest.login(creds);
  const user = appRouter.createCaller(
    await createContext(db, token, () => {}, false),
  );
  await user.logout();
  assert.equal(await getUser(db, token, false), null);
});
test("one winner for a race, no partial booking and correct private receipt", async (t) => {
  const { user, admin, key, guest, close, db } = await setup();
  t.after(close);
  const other = (await caller(db, 1)).client;
  const result = await Promise.allSettled([
    user.book({ ...key, seats: ["B1", "B2"] }),
    other.book({ ...key, seats: ["B3", "B2"] }),
  ]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  const lost = result.find((r) => r.status === "rejected");
  assert.equal(lost?.reason.code, "CONFLICT");
  const winning = result.find((r) => r.status === "fulfilled")!.value;
  assert.deepEqual((await guest.seats(key)).sort(), winning.seats);
  const rows = await admin.admin.breakdown(key);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].bookingId, winning.bookingId);
  const stats = (await admin.admin.overview()).results.find(
    (r) => r.hallId === key.hallId && r.start === key.start,
  )!;
  assert.deepEqual(
    [stats.bookings, stats.count, stats.revenue],
    [1, 2, winning.price * 2],
  );
  assert.equal(
    (await user.tickets()).length + (await other.tickets()).length,
    1,
  );
  await assert.rejects(admin.admin.remove({ id: key.hallId }), {
    code: "CONFLICT",
  });
});
test("show, seat range, duplicates, and show-specific availability are enforced", async (t) => {
  const { user, key, close } = await setup();
  t.after(close);
  for (const seats of [[], ["A0"], ["A1", "A1"], ["F2"], ["C9"]])
    await assert.rejects(user.book({ ...key, seats }), { code: "BAD_REQUEST" });
  await assert.rejects(
    user.book({ ...key, start: Date.now() - 1, seats: ["A1"] }),
    { code: "NOT_FOUND" },
  );
  await user.book({ ...key, seats: ["A1"] });
  await assert.rejects(user.book({ ...key, seats: ["A1"] }), {
    code: "CONFLICT",
  });
  const other = (await user.program()).shows.find(
    (s) => s.hall.id === key.hallId && s.start !== key.start,
  )!;
  assert.equal(
    (await user.seats({ ...key, start: other.start })).includes("A1"),
    false,
  );
});
test("groups of ten are priced by the server and an eleventh seat rejects the entire group", async (t) => {
  const { user, key, guest, show, close } = await setup();
  t.after(close);
  const seats = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "B1", "B2"];
  await assert.rejects(user.book({ ...key, seats: [...seats, "B3"] }), {
    code: "BAD_REQUEST",
  });
  assert.deepEqual(await guest.seats(key), []);
  const request = { ...key, seats, price: 1 };
  const ticket = await user.book(request);
  assert.equal(ticket.price, show.hall.price);
  assert.equal(ticket.seats.length, 10);
  assert.equal((await user.tickets())[0].price, show.hall.price);
});
test("empty hall lifecycle includes show generation, duplicate protection and removal", async (t) => {
  const { user, admin, db, close } = await setup();
  t.after(close);
  const input = {
    name: "New Studio",
    rows: 5,
    cols: 9,
    format: "2D" as const,
    price: 250,
  };
  const hall = await admin.admin.add(input);
  await assert.rejects(admin.admin.add({ ...input, name: "new studio" }), {
    code: "CONFLICT",
  });
  const show = (await user.program()).shows.find((s) => s.hall.id === hall.id)!;
  assert.ok(show);
  assert.equal(show.hall.price, 250);
  await admin.admin.remove({ id: hall.id });
  await admin.admin.remove({ id: "studio" });
  await seed(db);
  assert.ok(
    !(await user.program()).rooms.some((h) =>
      [hall.id, "studio"].includes(h.id),
    ),
  );
  await assert.rejects(
    user.book({ start: show.start, hallId: hall.id, seats: ["A1"] }),
    { code: "NOT_FOUND" },
  );
});
test("tickets and sessions persist after closing and reopening the SQLite file", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lumen-test-"));
  // Windows locks SQLite and its WAL while a connection is open.
  let active: ReturnType<typeof openTestDatabase> | undefined;
  t.after(() => {
    active?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(dir, "cinema.sqlite");
  active = openTestDatabase(file);
  await seed(active.db);
  const { client, token } = await caller(active.db, 0);
  const show = (await client.program()).shows.find(
    (s) => s.hall.id === "studio",
  )!;
  const key = { hallId: show.hall.id, start: show.start };
  const ticket = await client.book({ ...key, seats: ["D5"] });
  active.close();
  active = undefined;
  active = openTestDatabase(file);
  await seed(active.db);
  const again = appRouter.createCaller(
    await createContext(active.db, token, () => {}, true),
  );
  assert.deepEqual(await again.seats(key), ["D5"]);
  assert.equal((await again.tickets())[0].bookingId, ticket.bookingId);
});
test("HTTP cookie flow includes server authorization and blocks cross-site writes", async (t) => {
  const { db, close } = await setup();
  t.after(close);
  const login = (site: string) =>
    handler(
      new Request("https://lumen.test/api/trpc/login", {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": site },
        body: JSON.stringify(demoAccounts[0]),
      }),
      db,
      true,
    );
  assert.equal((await login("cross-site")).status, 403);
  const resp = await login("same-origin");
  assert.equal(resp.status, 200);
  const cookie = resp.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  const ask = (path: string) =>
    handler(
      new Request("https://lumen.test/api/trpc/" + path, {
        headers: { cookie: cookie.split(";")[0] },
      }),
      db,
      true,
    );
  assert.equal((await ask("tickets")).status, 200);
  const forbidden = await ask("admin.overview");
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error.data.stack, undefined);
});
test("each camera position matches its tier and completes the return to overview", async (t) => {
  const { show, close } = await setup();
  t.after(close);
  for (const [rows, cols] of [
    [3, 4],
    [8, 14],
    [14, 20],
  ]) {
    const r = roomGeometry({ ...show.hall, rows, cols });
    assert.equal(new Set(r.seats.map((s) => s.id)).size, rows * cols);
    assert.ok(sightline(r, r.seats[0]).angle > sightline(r, r.seats[1]).angle);
    const rig = new SeatCamera(r);
    rig.resize(1.6);
    const home = rig.camera.position.clone();
    const back = r.seats.at(-1)!;
    rig.select(back, false);
    assert.equal(rig.update(0.2), true);
    assert.equal(rig.update(0.8), false);
    assert.ok(Math.abs(rig.camera.position.y - back.y - 1.22) < 1e-5);
    assert.equal(rig.camera.position.x, back.x);
    rig.select(undefined, false);
    rig.update(1);
    assert.ok(rig.camera.position.distanceTo(home) < 1e-6);
  }
});

test("imported halls only sell seats present on the approved drawing", async (t) => {
  const { admin, user, guest, close } = await setup();
  t.after(close);
  const layout = [4, 26, 6].map((n, r) =>
    Array.from({ length: n }, (_, c): [number, number] => [
      100 * c + (c > 2 ? 150 : 0),
      r * 160,
    ]),
  );
  const input = {
    name: "Fan theatre",
    format: "2D" as const,
    price: 250,
    rows: 3,
    cols: 26,
    layout,
  };
  await assert.rejects(user.admin.add(input), { code: "FORBIDDEN" });
  await assert.rejects(admin.admin.add({ ...input, layout: undefined }), {
    code: "BAD_REQUEST",
  });
  await assert.rejects(admin.admin.add({ ...input, rows: 4 }), {
    code: "BAD_REQUEST",
  });
  await assert.rejects(
    admin.admin.add({
      ...input,
      layout: [
        [
          [0, 0],
          [3, 5],
        ],
        ...layout.slice(1),
      ],
    }),
    { code: "BAD_REQUEST" },
  );
  const hall = await admin.admin.add(input);
  const show = (await guest.program()).shows.find(
    (s) => s.hall.id === hall.id,
  )!;
  assert.deepEqual(show.hall.layout, layout);
  assert.equal(roomGeometry(show.hall).seats.length, 36);
  const key = { hallId: hall.id, start: show.start };
  await assert.rejects(user.book({ ...key, seats: ["B26", "A5"] }), {
    code: "BAD_REQUEST",
  });
  assert.deepEqual(await guest.seats(key), []);
  const ticket = await user.book({ ...key, seats: ["B26", "A4"] });
  assert.deepEqual(ticket.seats, ["A4", "B26"]);
  assert.deepEqual((await user.tickets())[0].hall.layout, layout);
  await assert.rejects(admin.admin.remove({ id: hall.id }), {
    code: "CONFLICT",
  });
});
