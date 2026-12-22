import { calendar, memberCode } from "../src/lib/engagement";
import { standard, deadline, afterDiscount, venuePath } from "../src/lib/brand";
import { showClock, priceList, cost } from "../src/lib/pricing";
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
  await assert.rejects(
    admin.admin.setPricing({
      id: hall.id,
      price: 300,
      version: 0,
      rules: [{ target: "A5", price: 475, day: "*", time: "*" }],
    }),
    { code: "BAD_REQUEST" },
  );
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

test("only admins can save valid prices and each edit needs the latest version", async (t) => {
  const { admin, user, guest, close, key, show } = await setup();
  t.after(close);
  const base = { id: key.hallId, price: 375, version: 0, rules: [] };
  await assert.rejects(guest.admin.setPricing(base), { code: "UNAUTHORIZED" });
  await assert.rejects(user.admin.setPricing(base), { code: "FORBIDDEN" });
  const rule = { day: "*", time: "*", target: "A1", price: 400 };
  for (const invalid of [
    { day: "2026-02-30" },
    { time: "09:01" },
    { target: "N40" },
    { target: "*" },
    { price: 49 },
    { price: 50.5 },
    { price: 5001 },
  ]) {
    await assert.rejects(
      admin.admin.setPricing({ ...base, rules: [{ ...rule, ...invalid }] }),
      { code: "BAD_REQUEST" },
    );
  }
  await assert.rejects(
    admin.admin.setPricing({ ...base, rules: [rule, rule] }),
    { code: "BAD_REQUEST" },
  );
  assert.equal((await guest.availability(key)).prices.A1, show.hall.price);
  assert.equal(await admin.admin.setPricing(base), 1);
  await assert.rejects(admin.admin.setPricing(base), { code: "CONFLICT" });
  await assert.rejects(user.book({ ...key, seats: ["A1"] }), {
    code: "CONFLICT",
  });
  assert.deepEqual(await guest.seats(key), []);
  assert.equal((await guest.availability(key)).prices.A1, 375);
});
test("mixed admission prices survive later edits in tickets, breakdown and revenue", async (t) => {
  const { admin, user, guest, close, key } = await setup();
  t.after(close);
  const { day, time, date } = showClock(key.start);
  const rules = [
    { day, time: "*", target: "*", price: 200 },
    { day: "*", time, target: "A", price: 425 },
    { day: date, time, target: "A1", price: 555 },
  ];
  const rates = { id: key.hallId, price: 300, version: 0, rules };
  const version = await admin.admin.setPricing(rates);
  const quote = await guest.availability(key);
  assert.equal(quote.version, version);
  const expected = { A1: 555, A2: 425, B1: 200 };
  const request = {
    ...key,
    version,
    seats: Object.keys(expected),
    seatPrices: { A1: 1 },
    price: 1,
  };
  const sold = await user.book(request);
  assert.deepEqual(sold.seatPrices, expected);
  assert.equal(cost(quote.prices, request.seats), 1180);
  await admin.admin.setPricing({ ...rates, version, rules: [], price: 475 });
  assert.equal((await guest.availability(key)).prices.B2, 475);
  assert.deepEqual((await user.tickets())[0].seatPrices, expected);
  const rows = await admin.admin.breakdown(key);
  assert.deepEqual(
    Object.fromEntries(rows.map((r) => [r.seat, r.price])),
    expected,
  );
  assert.equal(
    (await admin.admin.overview()).results.find(
      (r) => r.hallId === key.hallId && r.start === key.start,
    )?.revenue,
    1180,
  );
});
test("date beats weekday, exact time breaks ties, and seat overrides row in IST", async (t) => {
  const { show, close } = await setup();
  t.after(close);
  const start = Date.parse("2026-12-25T14:15:00Z");
  assert.deepEqual(showClock(start), {
    day: "Friday",
    time: "19:45",
    date: "2026-12-25",
  });
  const rates = [
    { target: "*", day: "Friday", time: "19:45", price: 300 },
    { target: "*", day: "2026-12-25", time: "*", price: 400 },
    { target: "*", day: "2026-12-25", time: "19:45", price: 450 },
    { target: "A", day: "*", time: "*", price: 550 },
    { target: "A1", day: "*", time: "*", price: 650 },
  ];
  for (const rules of [rates, [...rates].reverse()]) {
    const hall = { ...show.hall, pricing: { version: 1, rules } };
    const prices = priceList(hall, start);
    assert.deepEqual([prices.A1, prices.A2, prices.B1], [650, 550, 450]);
    assert.equal(priceList(hall, start - 215 * 60000).B1, 400);
    assert.equal(priceList(hall, start + 7 * 86400000).B1, 300);
    assert.equal(priceList(hall, start + 86400000).B1, hall.price);
    assert.equal(
      priceList(
        {
          ...hall,
          pricing: { version: 1, rules: rules.filter((r) => r.price !== 450) },
        },
        start,
      ).B1,
      400,
    );
  }
});

const sampleEvent = {
  title: "The Winter Stage",
  kind: "Concert" as const,
  language: "Instrumental",
  minutes: 90,
  artist: "Local ensemble",
  genre: "Jazz",
  description: "An evening concert",
  theme: "Amber" as const,
};
const sampleTiers = [
  { name: "Regular", price: null },
  { name: "Student", price: 175 },
];
const futureStart = () =>
  Math.ceil((Date.now() + 7 * 86400000) / 60000) * 60000;
const workspaceRoom = {
  name: "Studio",
  format: "2D" as const,
  price: 300,
  rows: 5,
  cols: 8,
};
test("business pages isolate halls, sales, prices and publication from the legacy cinema", async (t) => {
  const { close, user, guest, admin, key } = await setup();
  t.after(close);
  await assert.rejects(guest.business.list(), { code: "UNAUTHORIZED" });
  const { id: companyId } = await user.business.create({
    name: "North Cinema",
    city: "Mysuru",
  });
  const scope = { companyId };
  assert.deepEqual((await user.admin.overview(scope)).rooms, []);
  await assert.rejects(user.business.publish({ ...scope, published: true }), {
    code: "BAD_REQUEST",
  });
  const hall = await user.admin.add({ ...scope, ...workspaceRoom });
  const second = await admin.business.create({
    name: "South Cinema",
    city: "Pune",
  });
  await admin.admin.add({ companyId: second.id, ...workspaceRoom });
  await assert.rejects(user.admin.add({ ...scope, ...workspaceRoom }), {
    code: "CONFLICT",
  });
  assert.equal(
    (await guest.program()).rooms.some((r) => r.id === hall.id),
    false,
  );
  await assert.rejects(guest.program(scope), { code: "NOT_FOUND" });
  await assert.rejects(guest.availability({ ...key, hallId: hall.id }), {
    code: "NOT_FOUND",
  });
  await assert.rejects(admin.admin.overview(scope), { code: "FORBIDDEN" });
  await assert.rejects(
    user.admin.setPricing({
      ...scope,
      id: "studio",
      version: 0,
      price: 400,
      rules: [],
    }),
    { code: "NOT_FOUND" },
  );
  await assert.rejects(user.admin.remove({ ...scope, id: "studio" }), {
    code: "CONFLICT",
  });
  await user.business.publish({ ...scope, published: true });
  assert.equal((await guest.program(scope)).shows.length, 0);
  const { id: eventId } = await user.admin.saveEvent({
    ...scope,
    details: sampleEvent,
  });
  const { id: performanceId } = await user.admin.scheduleEvent({
    ...scope,
    hallId: hall.id,
    eventId,
    revision: 1,
    start: futureStart(),
    tiers: sampleTiers,
  });
  const programme = await guest.program(scope);
  assert.deepEqual(
    programme.rooms.map((r) => r.id),
    [hall.id],
  );
  const slot = {
    hallId: hall.id,
    start: programme.shows[0].start,
    performanceId,
    category: "Regular",
  };
  const ticket = await admin.book({ ...slot, seats: ["A1"] });
  const bookings = await user.admin.breakdown({ ...scope, ...slot });
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].name, "");
  assert.equal(bookings[0].email, "");
  assert.deepEqual(ticket.venue, { name: "North Cinema", city: "Mysuru" });
  assert.deepEqual(await admin.admin.breakdown(slot), []);
  assert.deepEqual(
    await admin.admin.breakdown({ ...slot, companyId: second.id }),
    [],
  );
  await user.business.publish({ ...scope, published: false });
  await assert.rejects(admin.book({ ...slot, seats: ["A2"] }), {
    code: "NOT_FOUND",
  });
  assert.equal((await admin.tickets())[0].bookingId, ticket.bookingId);
  assert.deepEqual((await admin.tickets())[0].venue, ticket.venue);
  assert.equal((await user.admin.breakdown({ ...scope, ...slot })).length, 1);
});
test("invitations grant scoped roles once, and revocation takes effect on the same session", async (t) => {
  const { close, user, db, admin, key } = await setup();
  t.after(close);
  let token = "";
  const signup = appRouter.createCaller(
    await createContext(db, undefined, (v) => (token = v), true),
  );
  await signup.register({
    name: "Test Staff",
    email: "staff@example.test",
    password: "password1234",
  });
  const member = appRouter.createCaller(
    await createContext(db, token, () => {}, true),
  );
  const { id: companyId } = await user.business.create({
    name: "North Cinema",
    city: "Mysuru",
  });
  const scope = { companyId };
  const pending = await user.business.invite({
    ...scope,
    label: "Unused code",
    role: "manager",
  });
  const [invitation] = await user.business.team(scope);
  await user.business.revoke({ ...scope, id: invitation.id });
  await assert.rejects(member.business.join({ code: pending.code }), {
    code: "BAD_REQUEST",
  });
  for (const role of ["manager", "analyst"] as const) {
    const { code } = await user.business.invite({
      ...scope,
      label: "Box office",
      role,
    });
    await assert.rejects(user.business.join({ code }), { code: "BAD_REQUEST" });
    assert.equal((await member.business.join({ code })).id, companyId);
    await assert.rejects(admin.business.join({ code }), {
      code: "BAD_REQUEST",
    });
    assert.equal((await member.business.list())[0].role, role);
    await member.admin.overview(scope);
    await member.admin.audience(scope);
    await assert.rejects(member.business.gifts(scope), { code: "FORBIDDEN" });
    await assert.rejects(member.business.issueGift({ ...scope, percent: 25 }), {
      code: "FORBIDDEN",
    });
    await assert.rejects(member.business.readBrand(scope), {
      code: "FORBIDDEN",
    });
    await assert.rejects(
      member.business.saveBrand({
        ...scope,
        settings: { brand: standard, slug: null, offers: [], revision: 0 },
      }),
      { code: "FORBIDDEN" },
    );
    await assert.rejects(member.admin.overview(), { code: "FORBIDDEN" });
    await assert.rejects(member.business.team(scope), { code: "FORBIDDEN" });
    await assert.rejects(
      member.business.publish({ ...scope, published: true }),
      { code: "FORBIDDEN" },
    );
    if (role === "manager") {
      await member.admin.add({ ...scope, ...workspaceRoom });
      assert.deepEqual(await member.admin.breakdown({ ...scope, ...key }), []);
    } else {
      for (const action of ["inspectPass", "admit"] as const)
        await assert.rejects(
          member.admin[action]({ ...scope, code: "a".repeat(32) }),
          { code: "FORBIDDEN" },
        );
      await assert.rejects(
        member.admin.cancel({ ...scope, bookingId: "booking" }),
        { code: "FORBIDDEN" },
      );
      await assert.rejects(
        member.admin.finance({ ...scope, from: 1, until: 1000 }),
        { code: "FORBIDDEN" },
      );
      await assert.rejects(member.admin.add({ ...scope, ...workspaceRoom }), {
        code: "FORBIDDEN",
      });
      await assert.rejects(member.admin.breakdown({ ...scope, ...key }), {
        code: "FORBIDDEN",
      });
    }
    const [entry] = await user.business.team(scope);
    assert.equal(entry.name, "Test Staff");
    await user.business.revoke({ ...scope, id: entry.id });
    await assert.rejects(member.admin.overview(scope), { code: "FORBIDDEN" });
    assert.deepEqual(await member.business.list(), []);
  }
});

test("custom programme enforces draft ownership, overlap, categories and immutable sold shows", async (t) => {
  const { close, user, guest, admin } = await setup();
  t.after(close);
  const { id: companyId } = await user.business.create({
      name: "Stage",
      city: "Kochi",
    }),
    scope = { companyId };
  const { id: hallId } = await user.admin.add({ ...scope, ...workspaceRoom });
  const { id: eventId } = await user.admin.saveEvent({
    ...scope,
    details: sampleEvent,
  });
  await assert.rejects(
    admin.admin.saveEvent({ ...scope, details: sampleEvent }),
    { code: "FORBIDDEN" },
  );
  await assert.rejects(admin.admin.discardEvent({ id: eventId }), {
    code: "CONFLICT",
  });
  const start = futureStart(),
    event = {
      ...scope,
      hallId,
      eventId,
      start,
      revision: 1,
      tiers: sampleTiers,
    };
  await assert.rejects(
    user.admin.scheduleEvent({ ...event, hallId: "studio" }),
    { code: "CONFLICT" },
  );
  await assert.rejects(
    user.admin.scheduleEvent({ ...event, start: start - 9 * 86400000 }),
    { code: "BAD_REQUEST" },
  );
  await assert.rejects(
    user.admin.scheduleEvent({
      ...event,
      tiers: [...sampleTiers, { name: "student", price: 500 }],
    }),
    { code: "BAD_REQUEST" },
  );
  await user.business.publish({ ...scope, published: true });
  assert.equal((await guest.program(scope)).shows.length, 0);
  const { id } = await user.admin.scheduleEvent(event);
  await assert.rejects(
    user.admin.scheduleEvent({ ...event, start: start + 89 * 60000 }),
    { code: "CONFLICT" },
  );
  const extra = await user.admin.scheduleEvent({
    ...event,
    start: start + 90 * 60000,
  });
  await user.admin.unschedule({ ...scope, id: extra.id });
  await user.admin.unschedule({ ...scope, id });
  await user.admin.saveEvent({
    ...scope,
    id: eventId,
    revision: 1,
    details: { ...sampleEvent, title: "Stage night" },
  });
  await assert.rejects(user.admin.scheduleEvent(event), { code: "CONFLICT" });
  const { id: performanceId } = await user.admin.scheduleEvent({
    ...event,
    revision: 2,
  });
  await assert.rejects(
    guest.availability({ hallId, start, performanceId: id }),
    { code: "NOT_FOUND" },
  );
  const slot = { hallId, start, performanceId };
  assert.equal(
    (await guest.program(scope)).shows[0].film?.title,
    "Stage night",
  );
  await assert.rejects(
    admin.book({ ...slot, seats: ["A1"], category: "Staff" }),
    { code: "BAD_REQUEST" },
  );
  const paid = await admin.book({
    ...slot,
    seats: ["A1", "B3"],
    category: "Student",
  });
  assert.deepEqual(paid.seatPrices, { A1: 175, B3: 175 });
  assert.equal(paid.film?.title, "Stage night");
  const other = await user.book({
    ...slot,
    seats: ["B4"],
    category: "Regular",
  });
  assert.equal(other.price, workspaceRoom.price);
  await assert.rejects(user.admin.unschedule({ ...scope, id: performanceId }), {
    code: "CONFLICT",
  });
  await assert.rejects(user.admin.discardEvent({ ...scope, id: eventId }), {
    code: "CONFLICT",
  });
  await assert.rejects(
    user.admin.saveEvent({
      ...scope,
      id: eventId,
      revision: 2,
      details: sampleEvent,
    }),
    { code: "CONFLICT" },
  );
  assert.equal((await user.admin.overview(scope)).results[0].revenue, 650);
  assert.equal(
    (await user.admin.breakdown({ ...scope, ...slot })).filter(
      (r) => r.category === "Student",
    ).length,
    2,
  );
  await user.business.publish({ ...scope, published: false });
  const [ticket] = await admin.tickets();
  assert.equal(ticket.category, "Student");
  assert.equal(ticket.film?.title, "Stage night");
});
test("a custom schedule preserves sold legacy screenings and blocks stale demo checkout", async (t) => {
  const { close, user, guest, admin, key } = await setup();
  t.after(close);
  const { id: eventId } = await admin.admin.saveEvent({ details: sampleEvent });
  const next = (await guest.program()).shows.filter(
    (s) => s.hall.id === key.hallId,
  )[1];
  await user.book({ ...key, seats: ["A1"] });
  const event = {
    hallId: key.hallId,
    eventId,
    revision: 1,
    tiers: sampleTiers,
  };
  await assert.rejects(
    admin.admin.scheduleEvent({ ...event, start: key.start }),
    { code: "CONFLICT" },
  );
  await admin.admin.scheduleEvent({ ...event, start: futureStart() });
  const shows = (await guest.program()).shows.filter(
    (s) => s.hall.id === key.hallId,
  );
  assert.equal(shows.length, 2);
  assert.equal(shows[0].start, key.start);
  await user.book({ ...key, seats: ["A2"] });
  await assert.rejects(
    user.book({ ...key, start: next.start, seats: ["A3"] }),
    { code: "NOT_FOUND" },
  );
});

test("a single expiring hold protects the whole group, including against legacy checkout", async (t) => {
  const { user, admin, guest, key, close } = await setup();
  t.after(close);
  const seats = ["D2", "D1"];
  await assert.rejects(guest.hold({ ...key, seats }), { code: "UNAUTHORIZED" });
  const lock = await user.hold({ ...key, seats });
  assert.deepEqual(lock.seats, ["D1", "D2"]);
  assert.ok(lock.expires <= Date.now() + 300000);
  assert.equal((await user.availability(key)).mine?.id, lock.id);
  for (const [account, expected] of [
    [guest, 2],
    [user, 0],
  ] as const) {
    const slot = (await account.program()).shows.find(
      (s) => s.hall.id === key.hallId && s.start === key.start,
    )!;
    assert.equal(slot.held, expected);
    assert.equal(slot.sold, 0);
  }
  const separate = (await guest.program()).shows.find(
    (s) => s.hall.id !== key.hallId,
  )!;
  const remote = await user.availability({
    hallId: separate.hall.id,
    start: separate.start,
  });
  assert.equal(remote.other, lock.id);
  assert.equal(remote.mine, null);
  assert.deepEqual(remote.held, []);
  const visible = await guest.availability(key);
  assert.equal(visible.mine, null);
  assert.deepEqual(visible.held, lock.seats);
  await assert.rejects(admin.hold({ ...key, seats: ["D2", "D3"] }), {
    code: "CONFLICT",
  });
  await admin.release({ id: lock.id });
  await assert.rejects(admin.book({ ...key, seats: ["D1"] }), {
    code: "CONFLICT",
  });
  await assert.rejects(admin.book({ ...key, seats, holdId: lock.id }), {
    code: "CONFLICT",
  });
  await assert.rejects(user.book({ ...key, seats: ["D1"], holdId: lock.id }), {
    code: "CONFLICT",
  });
  assert.deepEqual(await guest.seats(key), []);
  await user.book({ ...key, seats, holdId: lock.id });
  assert.equal((await user.availability(key)).mine, null);
  assert.deepEqual((await guest.seats(key)).sort(), lock.seats);
});
test("released and expired holds no longer block new purchases", async (t) => {
  const { user, admin, key, close } = await setup();
  t.after(close);
  const order = { ...key, seats: ["D5"] };
  const first = await user.hold(order);
  await user.release(first);
  const second = await admin.hold(order);
  t.mock.method(Date, "now", () => second.expires + 1);
  await assert.rejects(admin.book({ ...order, holdId: second.id }));
  assert.deepEqual((await user.availability(key)).held, []);
  if (second.expires < key.start - 1) await user.book(order);
});
test("one QR per booking, workspace-only preview, single use, no cancellation after entry", async (t) => {
  const { user, admin, guest, key, close } = await setup();
  t.after(close);
  const order = await user.book({ ...key, seats: ["C1", "C2"] });
  const [pass] = await user.tickets(),
    code = pass.entryCode!;
  assert.match(code, /^[0-9a-f]{32}$/);
  assert.equal((await admin.tickets()).length, 0);
  const { id: companyId } = await admin.business.create({
    name: "Other Venue",
    city: "Delhi",
  });
  await assert.rejects(guest.admin.admit({ code }), { code: "UNAUTHORIZED" });
  await assert.rejects(user.admin.admit({ code }), { code: "FORBIDDEN" });
  await assert.rejects(admin.admin.inspectPass({ code, companyId }), {
    code: "NOT_FOUND",
  });
  await assert.rejects(admin.admin.admit({ code, companyId }), {
    code: "CONFLICT",
  });
  t.mock.method(Date, "now", () => key.start - 3600001);
  assert.equal((await admin.admin.inspectPass({ code })).status, "early");
  await assert.rejects(admin.admin.admit({ code }), { code: "CONFLICT" });
  t.mock.restoreAll();
  t.mock.method(Date, "now", () => key.start - 600000);
  const review = await admin.admin.inspectPass({ code });
  assert.equal(review.status, "ready");
  assert.equal(review.ticket.entryCode, undefined);
  const scans = await Promise.allSettled([
    admin.admin.admit({ code }),
    admin.admin.admit({ code }),
  ]);
  assert.equal(scans.filter((s) => s.status === "fulfilled").length, 1);
  assert.equal((await admin.admin.inspectPass({ code })).status, "used");
  assert.equal((await user.tickets())[0].entryCode, undefined);
  assert.ok((await admin.admin.breakdown(key)).every((s) => s.checkedAt));
  await assert.rejects(user.cancel({ bookingId: order.bookingId }), {
    code: "CONFLICT",
  });
  await assert.rejects(admin.admin.cancel({ bookingId: order.bookingId }), {
    code: "CONFLICT",
  });
});
test("cancellation preserves history, invalidates QR and releases all seats for resale", async (t) => {
  const { user, admin, guest, key, close } = await setup();
  t.after(close);
  const order = { ...key, seats: ["C1", "C2"] };
  const { bookingId } = await user.book(order);
  const code = (await user.tickets())[0].entryCode!;
  await assert.rejects(admin.cancel({ bookingId }), { code: "CONFLICT" });
  const { id: companyId } = await admin.business.create({
    name: "Other Cinema",
    city: "Pune",
  });
  await assert.rejects(admin.admin.cancel({ bookingId, companyId }), {
    code: "CONFLICT",
  });
  await user.cancel({ bookingId });
  await assert.rejects(admin.admin.inspectPass({ code }), {
    code: "NOT_FOUND",
  });
  await assert.rejects(admin.admin.admit({ code }), { code: "CONFLICT" });
  const [archive] = await user.tickets();
  assert.ok(archive.cancelledAt);
  assert.equal(archive.entryCode, undefined);
  assert.deepEqual(archive.seats, order.seats);
  assert.deepEqual(await guest.seats(key), []);
  assert.equal((await admin.admin.breakdown(key)).length, 0);
  const replacement = await user.book(order);
  assert.notEqual(replacement.bookingId, bookingId);
  await admin.admin.cancel({ bookingId: replacement.bookingId });
  assert.ok((await user.tickets()).every((s) => s.cancelledAt));
});

test("admission and cancellation cannot both win for the same booking", async (t) => {
  const { user, admin, key, close } = await setup();
  t.after(close);
  const { bookingId } = await user.book({ ...key, seats: ["C2"] });
  const code = (await user.tickets())[0].entryCode!;
  t.mock.method(Date, "now", () => key.start - 600000);
  const outcomes = await Promise.allSettled([
    user.cancel({ bookingId }),
    admin.admin.admit({ code }),
  ]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  const [ticket] = await user.tickets();
  assert.notEqual(Boolean(ticket.checkedAt), Boolean(ticket.cancelledAt));
  assert.equal(ticket.entryCode, undefined);
});
test("an unused pass expires when the show ends", async (t) => {
  const { user, admin, key, close } = await setup();
  t.after(close);
  const { bookingId } = await user.book({ ...key, seats: ["C3"] });
  const [{ entryCode: code, ends }] = await user.tickets();
  t.mock.method(Date, "now", () => ends!);
  assert.equal(
    (await admin.admin.inspectPass({ code: code! })).status,
    "ended",
  );
  await assert.rejects(admin.admin.admit({ code: code! }), {
    code: "CONFLICT",
  });
  await assert.rejects(user.cancel({ bookingId }), { code: "CONFLICT" });
  assert.equal((await user.tickets())[0].entryCode, undefined);
});

test("test checkout requires an exact held quote, tracks a decline and refunds once", async (t) => {
  const { user, guest, admin, key, show, close } = await setup();
  t.after(close);
  const order = { ...key, seats: ["A1", "A2"] },
    range = { from: Date.now() - 60000, until: Date.now() + 60000 };
  const expected = show.hall.price * 2,
    simulation = { method: "UPI" as const, expected };
  await assert.rejects(user.book({ ...order, simulation }), {
    code: "CONFLICT",
  });
  const { id: holdId } = await user.hold(order);
  await assert.rejects(
    user.book({ ...order, holdId, simulation: { ...simulation, expected: 1 } }),
    { code: "CONFLICT" },
  );
  await assert.rejects(
    admin.book({
      ...order,
      holdId,
      simulation: { ...simulation, decline: true },
    }),
    { code: "CONFLICT" },
  );
  assert.deepEqual(await admin.admin.finance(range), []);
  await assert.rejects(
    user.book({
      ...order,
      holdId,
      simulation: { ...simulation, decline: true },
    }),
    /declined/,
  );
  assert.deepEqual(await user.tickets(), []);
  assert.equal((await user.availability(key)).mine?.id, holdId);
  const sale = await user.book({ ...order, holdId, simulation });
  assert.equal(sale.payment?.amount, expected);
  assert.deepEqual((await user.tickets())[0].payment, sale.payment);
  await assert.rejects(user.book({ ...order, holdId, simulation }), {
    code: "CONFLICT",
  });
  const rows = await admin.admin.finance(range);
  assert.equal(rows.length, 2);
  assert.equal(
    rows.filter((r) => r.outcome === "sale")[0].bookingId,
    sale.bookingId,
  );
  assert.ok(
    rows.every((r) => r.matched && !("holdId" in r) && !("userId" in r)),
  );
  await assert.rejects(guest.admin.finance(range), { code: "UNAUTHORIZED" });
  await assert.rejects(user.admin.finance(range), { code: "FORBIDDEN" });
  const company = await admin.business.create({
    name: "Other",
    city: "Chennai",
  });
  assert.deepEqual(
    await admin.admin.finance({ ...range, companyId: company.id }),
    [],
  );
  const later = Date.now() + 100;
  t.mock.method(Date, "now", () => later);
  await admin.admin.cancel({ bookingId: sale.bookingId });
  await assert.rejects(user.cancel({ bookingId: sale.bookingId }));
  assert.deepEqual((await user.tickets())[0].payment, sale.payment);
  const refunds = await admin.admin.finance({ ...range, from: later });
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].outcome, "refund");
  assert.equal(refunds[0].amount, expected);
  assert.ok((await admin.admin.finance(range)).every((r) => r.matched));
  await user.book(order);
  assert.equal((await admin.admin.finance(range)).length, 3);
});
test("concurrent payment retries produce exactly one simulated sale", async (t) => {
  const { user, admin, key, show, close } = await setup();
  t.after(close);
  const order = { ...key, seats: ["B2"] };
  const { id: holdId } = await user.hold(order);
  const pay = () =>
    user.book({
      ...order,
      holdId,
      simulation: { method: "Card", expected: show.hall.price },
    });
  const results = await Promise.allSettled([pay(), pay()]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rows = await admin.admin.finance({
    from: Date.now() - 60000,
    until: Date.now() + 60000,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].method, "Card");
  assert.equal(rows[0].matched, true);
});

test("only owners can edit branding and public links respect publication and hide codes", async (t) => {
  const { user, admin, guest, close } = await setup();
  t.after(close);
  const { id: companyId } = await user.business.create({
    name: "Violet Cinema",
    city: "Mysuru",
  });
  const settings = {
    revision: 0,
    slug: "violet-cinema",
    brand: { ...standard, headline: "Welcome", cutoff: 60 },
    offers: [{ code: "NIGHTS", percent: 20, through: "" }],
  };
  await assert.rejects(admin.business.saveBrand({ companyId, settings }), {
    code: "FORBIDDEN",
  });
  await assert.rejects(
    user.business.saveBrand({
      companyId,
      settings: {
        ...settings,
        brand: { ...standard, logo: "https://example.com/t.png" },
      },
    }),
    { code: "BAD_REQUEST" },
  );
  await assert.rejects(
    user.business.saveBrand({
      companyId,
      settings: {
        ...settings,
        offers: [...settings.offers, ...settings.offers],
      },
    }),
    { code: "BAD_REQUEST" },
  );
  await user.business.saveBrand({ companyId, settings });
  assert.equal(
    (await user.business.readBrand({ companyId })).slug,
    settings.slug,
  );
  await assert.rejects(user.business.saveBrand({ companyId, settings }), {
    code: "CONFLICT",
  });
  await assert.rejects(
    user.business.saveBrand({
      companyId,
      settings: { ...settings, revision: 1, slug: "new-name" },
    }),
    { code: "CONFLICT" },
  );
  await assert.rejects(
    admin.business.saveBrand({ companyId: "lumen", settings }),
    { code: "CONFLICT" },
  );
  await assert.rejects(guest.program({ slug: settings.slug }), {
    code: "NOT_FOUND",
  });
  await user.admin.add({ companyId, ...workspaceRoom });
  await user.business.publish({ companyId, published: true });
  const page = await guest.program({ slug: settings.slug });
  assert.equal(page.company.id, companyId);
  assert.deepEqual(page.company, (await guest.program({ companyId })).company);
  assert.equal(page.company.brand?.headline, "Welcome");
  assert.ok(!JSON.stringify(page).includes("NIGHTS"));
  assert.equal((await admin.promo({ companyId, code: "nights" })).percent, 20);
  await assert.rejects(admin.promo({ companyId: "lumen", code: "NIGHTS" }));
  await user.business.publish({ companyId, published: false });
  await assert.rejects(guest.program({ slug: settings.slug }), {
    code: "NOT_FOUND",
  });
  assert.equal(venuePath(companyId, settings.slug), "/?venue=violet-cinema");
});
test("saved terms, discounted test receipts and final sale survive settings changes", async (t) => {
  const { user, admin, key, show, close } = await setup();
  t.after(close);
  const companyId = "lumen",
    scope = { companyId },
    order = { ...key, seats: ["C1", "C2"] };
  const old = await user.book({ ...key, seats: ["D1"] });
  const settings = {
    brand: { ...standard, cutoff: -1, note: "Meet at gate 2" },
    revision: 0,
    slug: null,
    offers: [
      { code: "SAVE25", percent: 25, through: "" },
      { code: "PAST", percent: 50, through: "2000-01-01" },
    ],
  };
  await admin.business.saveBrand({ ...scope, settings });
  await assert.rejects(user.book(order), { code: "CONFLICT" });
  await assert.rejects(user.book({ ...order, revision: 1, promo: "PAST" }), {
    code: "BAD_REQUEST",
  });
  const { id: holdId } = await user.hold(order);
  const expected = afterDiscount(show.hall.price, 25) * 2;
  const result = await user.book({
    ...order,
    holdId,
    revision: 1,
    promo: "save25",
    simulation: { method: "UPI", expected },
  });
  assert.equal(result.payment?.amount, expected);
  assert.equal(result.terms?.discount, show.hall.price * 2 - expected);
  await admin.business.saveBrand({
    ...scope,
    settings: { ...settings, revision: 1, offers: [], brand: standard },
  });
  const issued = (await user.tickets()).find(
    (b) => b.bookingId === result.bookingId,
  )!;
  assert.equal(issued.terms?.brand?.note, "Meet at gate 2");
  assert.equal(issued.terms?.until, 0);
  await assert.rejects(user.cancel({ bookingId: result.bookingId }), {
    code: "CONFLICT",
  });
  await user.cancel({ bookingId: old.bookingId });
  await admin.admin.cancel({ bookingId: result.bookingId });
  const finance = await admin.admin.finance({
    from: Date.now() - 60000,
    until: Date.now() + 60000,
  });
  assert.equal(finance.length, 2);
  assert.ok(finance.every((r) => r.amount === expected && r.matched));
  assert.equal(afterDiscount(275, 10), 248);
  assert.equal(deadline(key.start, 60), key.start - 3600000);
});
test("customer cancellation stops exactly at the agreed cutoff", async (t) => {
  const { user, admin, guest, close } = await setup();
  t.after(close);
  const show = (await guest.program()).shows.at(-1)!;
  await admin.business.saveBrand({
    companyId: "lumen",
    settings: {
      revision: 0,
      slug: null,
      brand: { ...standard, cutoff: 60 },
      offers: [],
    },
  });
  const seat = await guest.availability({
    hallId: show.hall.id,
    start: show.start,
  });
  const id = Object.keys(seat.prices).find((k) => !seat.taken.includes(k))!;
  const ticket = await user.book({
    hallId: show.hall.id,
    start: show.start,
    revision: 1,
    seats: [id],
  });
  t.mock.method(Date, "now", () => show.start - 3600000);
  await assert.rejects(user.cancel({ bookingId: ticket.bookingId }), {
    code: "CONFLICT",
  });
});

test("sold-out alerts respect live holds, other users and purchases", async (t) => {
  const { user, guest, admin, key, close } = await setup();
  t.after(close);
  await assert.rejects(guest.waitJoin(key), { code: "UNAUTHORIZED" });
  await assert.rejects(user.waitJoin(key), { code: "CONFLICT" });
  const seats = Object.keys((await user.availability(key)).prices);
  assert.equal(seats.length, 40);
  for (let i = 0; i < 30; i += 10)
    await admin.book({ ...key, seats: seats.slice(i, i + 10) });
  const hold = await admin.hold({ ...key, seats: seats.slice(30) });
  await assert.rejects(admin.waitJoin(key), { code: "CONFLICT" });
  await user.waitJoin(key);
  await assert.rejects(user.waitJoin(key), { code: "CONFLICT" });
  await admin.waitLeave(key);
  assert.deepEqual((await admin.inbox()).waiting, []);
  assert.equal((await user.inbox()).waiting[0].free, 0);
  assert.equal((await admin.admin.audience({ companyId: "lumen" })).waiting, 1);
  await admin.release({ id: hold.id });
  assert.equal((await user.inbox()).waiting[0].free, 10);
  await user.waitLeave(key);
  assert.deepEqual((await user.inbox()).waiting, []);
  const last = await admin.book({ ...key, seats: seats.slice(30) });
  await user.waitJoin(key);
  await admin.cancel({ bookingId: last.bookingId });
  assert.equal((await user.inbox()).waiting[0].free, 10);
  await user.book({ ...key, seats: [seats[39]] });
  assert.deepEqual((await user.inbox()).waiting, []);
});
test("gift voucher is venue scoped, atomic across two orders and restored on cancellation", async (t) => {
  const { user, admin, key, close } = await setup();
  t.after(close);
  const companyId = "lumen",
    scope = { companyId };
  const { code } = await admin.business.issueGift({ ...scope, percent: 20 });
  assert.equal((await user.promo({ ...scope, code })).percent, 20);
  const other = await user.business.create({
    name: "Gift Theatre",
    city: "Pune",
  });
  await assert.rejects(user.promo({ companyId: other.id, code }));
  const both = await Promise.allSettled(
    ["A1", "A2"].map((seat) =>
      user.book({ ...key, seats: [seat], promo: code }),
    ),
  );
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await user.seats(key)).length, 1);
  const [issued] = await user.tickets();
  assert.equal(issued.terms?.promo, "Gift voucher");
  assert.equal(issued.terms?.discount, 56);
  assert.ok(!JSON.stringify(issued).includes(code));
  assert.equal((await admin.business.gifts(scope))[0].used, 1);
  await assert.rejects(admin.business.voidGift({ ...scope, code }));
  await user.cancel({ bookingId: issued.bookingId });
  assert.equal((await admin.business.gifts(scope))[0].used, 0);
  await admin.business.voidGift({ ...scope, code });
  await assert.rejects(user.book({ ...key, seats: ["A2"], promo: code }));
});
test("upcoming reminders and calendar contain no admission secrets", async (t) => {
  const { user, key, close } = await setup();
  t.after(close);
  const sale = await user.book({ ...key, seats: ["A1"] });
  const [pass] = await user.tickets();
  const ics = calendar({
    ...pass,
    hall: { ...pass.hall, name: "North, Hall; 1\nEND:VEVENT" },
  });
  assert.ok(ics.includes("TRIGGER:-PT1H"));
  assert.equal(ics.split("\r\nEND:VEVENT").length, 2);
  assert.ok(!ics.includes(pass.entryCode!) && !ics.includes(pass.bookingId));
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  assert.equal((await user.inbox()).soon, 1);
  await user.cancel({ bookingId: sale.bookingId });
  assert.equal((await user.inbox()).soon, 0);
  assert.equal(calendar((await user.tickets())[0]), "");
});
test("loyalty uses distinct completed visits, feedback is verified and venue totals are isolated", async (t) => {
  const { user, admin, guest, close } = await setup();
  t.after(close);
  const scope = { companyId: "lumen" };
  await admin.business.saveBrand({
    ...scope,
    settings: {
      brand: { ...standard, club: true },
      revision: 0,
      slug: null,
      offers: [],
    },
  });
  const shows = (await guest.program()).shows
    .filter((s) => s.hall.id === "studio")
    .slice(0, 8);
  const offer = { ...scope, code: memberCode };
  assert.equal((await user.club(scope))?.visits, 0);
  await assert.rejects(user.promo(offer));
  const orders = [];
  for (const [i, s] of shows.slice(0, 5).entries()) {
    const order = await user.book({
      hallId: s.hall.id,
      start: s.start,
      revision: 1,
      seats: i === 0 ? ["A1", "A2"] : ["A1"],
    });
    orders.push(order);
  }
  const review = {
    bookingId: orders[0].bookingId,
    rating: 5,
    topic: "Sound" as const,
  };
  await assert.rejects(user.rate(review), { code: "CONFLICT" });
  for (const order of orders) {
    const pass = (await user.tickets()).find(
      (x) => x.bookingId === order.bookingId,
    )!;
    t.mock.method(Date, "now", () => pass.start - 60000);
    await admin.admin.admit({ code: pass.entryCode! });
    await assert.rejects(user.rate({ ...review, bookingId: order.bookingId }), {
      code: "CONFLICT",
    });
    t.mock.restoreAll();
  }
  t.mock.method(Date, "now", () => shows[5].start - 30000);
  await assert.rejects(admin.rate(review));
  await user.rate(review);
  await user.rate({ ...review, rating: 4 });
  assert.equal(
    (await user.tickets()).find((x) => x.bookingId === review.bookingId)
      ?.rating,
    4,
  );
  const stats = await admin.admin.audience(scope);
  assert.equal(stats.average, 4);
  assert.equal(stats.sound, 1);
  assert.equal(stats.reviews, 1);
  assert.equal(stats.repeat, 1);
  assert.equal(stats.customers, 1);
  assert.equal(stats.visits, 5);
  const other = await user.business.create({
    name: "Other Theatre",
    city: "Pune",
  });
  assert.equal(
    (await user.admin.audience({ companyId: other.id })).customers,
    0,
  );
  assert.equal((await user.promo(offer)).percent, 10);
  const member = await user.book({
    hallId: shows[6].hall.id,
    start: shows[6].start,
    seats: ["D1"],
    revision: 1,
    promo: memberCode,
  });
  assert.equal(member.terms?.promo, "Member rate");
  assert.equal(member.terms.discount, 28);
});

test("ticket updates follow a group through cancellation and read receipts never swallow a newer alert", async (t) => {
  const { user, guest, admin, close, key } = await setup();
  t.after(close);
  const { bookingId } = await user.book({ ...key, seats: ["A1", "A2"] });
  const ticket = { bookingId };
  const first = await user.ticketUpdates(ticket);
  assert.deepEqual(
    first.entries.map((e) => e.kind),
    ["confirmed"],
  );
  assert.deepEqual((await user.inbox()).updates, [bookingId]);
  await assert.rejects(guest.ticketUpdates(ticket), { code: "UNAUTHORIZED" });
  await assert.rejects(admin.ticketUpdates(ticket), { code: "NOT_FOUND" });
  await user.cancel(ticket);
  await user.readUpdates({ ...ticket, through: first.entries[0].id });
  const log = await user.ticketUpdates(ticket);
  assert.deepEqual(
    log.entries.map((e) => e.kind),
    ["confirmed", "cancelled"],
  );
  const through = log.entries.at(-1)!.id;
  await admin.readUpdates({ ...ticket, through });
  assert.deepEqual((await user.inbox()).updates, [bookingId]);
  await user.readUpdates({ ...ticket, through });
  assert.deepEqual((await user.inbox()).updates, []);
});
test("only ticket holders start support, venue staff reply once and resolved cases can reopen", async (t) => {
  const { user, admin, close, key, guest } = await setup();
  t.after(close);
  const { bookingId } = await user.book({ ...key, seats: ["B1"] });
  const scope = { companyId: "lumen" },
    ticket = { bookingId };
  const request = {
    ...ticket,
    last: 0,
    topic: "Entry" as const,
    body: "Is there step-free access?",
  };
  await assert.rejects(admin.admin.conversation({ ...scope, ...ticket }), {
    code: "NOT_FOUND",
  });
  await assert.rejects(admin.askVenue(request), { code: "CONFLICT" });
  await assert.rejects(guest.askVenue(request), { code: "UNAUTHORIZED" });
  await assert.rejects(user.askVenue({ ...request, body: "    " }), {
    code: "BAD_REQUEST",
  });
  await assert.rejects(user.askVenue({ ...request, body: "x".repeat(601) }), {
    code: "BAD_REQUEST",
  });
  const first = await user.askVenue(request);
  await assert.rejects(user.askVenue({ ...request, last: first.id }), {
    code: "CONFLICT",
  });
  const queue = await admin.admin.desk(scope);
  assert.equal(queue.cases[0].id, first.id);
  assert.ok(!JSON.stringify(queue).includes(request.body));
  const foreign = await user.business.create({
    name: "Independent",
    city: "Pune",
  });
  const other = { companyId: foreign.id };
  assert.equal((await user.admin.desk(other)).cases.length, 0);
  await assert.rejects(user.admin.conversation({ ...ticket, ...other }), {
    code: "NOT_FOUND",
  });
  const reply = {
    ...request,
    last: first.id,
    resolve: true,
    body: "Use the east entrance.",
  };
  await assert.rejects(user.admin.respond({ ...reply, ...other }), {
    code: "CONFLICT",
  });
  await assert.rejects(user.admin.respond({ ...reply, ...scope }), {
    code: "FORBIDDEN",
  });
  const race = await Promise.allSettled([
    admin.admin.respond({ ...reply, ...scope }),
    admin.admin.respond({ ...reply, ...scope }),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  const received = (await user.ticketUpdates(ticket)).entries.at(-1)!;
  assert.equal(received.kind, "resolved");
  assert.equal(received.body, reply.body);
  assert.ok(!("actor" in received));
  const journal = await admin.admin.audit(scope);
  assert.equal(journal[0].kind, "resolved");
  assert.ok(!JSON.stringify(journal).includes(reply.body));
  assert.equal(
    (await admin.admin.audit({ ...scope, before: journal[0].id }))[0].kind,
    "request",
  );
  await user.askVenue({
    ...request,
    last: received.id,
    body: "Is there a lift?",
  });
  assert.equal((await admin.admin.desk(scope)).cases[0].kind, "request");
});
test("workspace owners control activity history, managers can work cases and analysts cannot", async (t) => {
  const { user, admin, close } = await setup();
  t.after(close);
  const scope = { companyId: "lumen" };
  for (const role of ["analyst", "manager"] as const) {
    const pending = await admin.business.invite({
      ...scope,
      label: "Ticket team",
      role,
    });
    await user.business.join({ code: pending.code });
    await assert.rejects(user.admin.audit(scope), { code: "FORBIDDEN" });
    if (role === "analyst")
      await assert.rejects(user.admin.desk(scope), { code: "FORBIDDEN" });
    else assert.deepEqual((await user.admin.desk(scope)).cases, []);
    const [member] = await admin.business.team(scope);
    await admin.business.revoke({ ...scope, id: member.id });
    await assert.rejects(user.admin.desk(scope), { code: "FORBIDDEN" });
  }
  assert.deepEqual(
    (await admin.admin.audit(scope)).slice(0, 3).map((a) => a.kind),
    ["revoked", "joined", "invited"],
  );
});
