import assert from "node:assert/strict";
import test from "node:test";
import { cloud, query } from "../src/server/supabase";
import { appRouter, createContext } from "../src/server/router";
const env = {
  SUPABASE_URL: "https://example.invalid/",
  SUPABASE_PUBLISHABLE_KEY: "test-public",
  LUMEN_SERVER_KEY: "test-server",
};

test("only absent cloud configuration enables local storage", () => {
  assert.equal(cloud({}), undefined);
  for (const key of Object.keys(env)) {
    for (const value of [undefined, "", " "])
      assert.throws(() => cloud({ ...env, [key]: value }), /Incomplete/);
  }
  assert.throws(() => cloud({ LUMEN_SERVER_KEY: "" }), /Incomplete/);
  assert.throws(
    () => cloud({ ...env, SUPABASE_URL: "http://example.invalid" }),
    /Invalid/,
  );
  assert.ok(cloud({ ...env, SUPABASE_URL: "http://localhost:54321" }));
});
test("cloud booking sends server-priced seats and reports a whole-group conflict", async (t) => {
  const hall = {
    id: "studio",
    companyId: "lumen",
    name: "Studio",
    rows: 5,
    cols: 8,
    format: "2D",
    price: 280,
    rotation: 0,
  };
  const operations: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.equal(url, "https://example.invalid/rest/v1/rpc/lumen_api");
      const headers = new Headers(options.headers);
      assert.equal(headers.get("apikey"), env.SUPABASE_PUBLISHABLE_KEY);
      assert.equal(headers.get("x-lumen-key"), env.LUMEN_SERVER_KEY);
      assert.equal(options.redirect, "manual");
      assert.equal(options.cache, "no-store");
      const { op, p } = JSON.parse(String(options.body));
      operations.push(op);
      switch (op) {
        case "session":
          return Response.json([
            {
              id: "user",
              email: "user@example.test",
              role: "user",
              name: "Test",
            },
          ]);
        case "publicCompany":
          return Response.json([
            {
              id: "lumen",
              name: "Lumen Cinema",
              city: "Bengaluru",
              revision: 0,
            },
          ]);
        case "rooms":
          return Response.json([hall]);
        case "calendar":
        case "counts":
          return Response.json([]);
        case "book":
          assert.deepEqual(p.seats, ["D4", "D5"]);
          assert.equal(p.price, hall.price);
          assert.equal(p.userId, "user");
          return Response.json({ code: "23505" }, { status: 409 });
        default:
          throw Error("Unexpected operation");
      }
    },
  );
  const user = appRouter.createCaller(
    await createContext(cloud(env)!, "test-session", () => {}, false),
  );
  await assert.rejects(user.admin.overview(), { code: "FORBIDDEN" });
  const show = (await user.program()).shows.at(-1)!;
  await assert.rejects(
    user.book({ hallId: hall.id, start: show.start, seats: ["D5", "D4"] }),
    { code: "CONFLICT" },
  );
  assert.deepEqual(operations, [
    "session",
    "publicCompany",
    "rooms",
    "calendar",
    "counts",
    "rooms",
    "calendar",
    "publicCompany",
    "book",
  ]);
});
test("the Worker rejects redirects without sending credentials to another URL", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.redirect("https://other.invalid/", 307),
  );
  await assert.rejects(
    cloud(env)!.call("rooms", {}),
    /Unexpected database redirect/,
  );
  assert.equal(fetch.mock.callCount(), 1);
});
test("cloud failures including non-JSON gateway errors never use the local database", async (t) => {
  const local = t.mock.fn(async () => []);
  const request = () => query(cloud(env)!, "rooms", {}, local);
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("Bad gateway", { status: 502 }),
  );
  await assert.rejects(request(), /Database request failed for rooms \(502\)/);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("offline");
  });
  await assert.rejects(request(), /offline/);
  assert.equal(local.mock.callCount(), 0);
});
