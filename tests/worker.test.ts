import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { hostedDB, type Binding } from "../hosted/database";
import { seed } from "../src/server/seed";
import { createContext, appRouter } from "../src/server/router";
import { demoAccounts } from "../src/lib/demo";
// Exercise the second adapter against a real SQLite database with a D1-shaped interface.
test("hosted adapter handles seeding, positional result columns and returning clauses", async (t) => {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const name of readdirSync("drizzle")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync("drizzle/" + name, "utf8"));
  const binding: Binding = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      stmt.setReturnArrays(true);
      let args: SQLInputValue[] = [];
      return {
        bind(...values) {
          args = values as SQLInputValue[];
          return this;
        },
        async run() {
          return stmt.run(...args);
        },
        async raw() {
          return stmt.all(...args) as unknown as unknown[][];
        },
      };
    },
    async batch(stmts) {
      assert.ok(stmts.length <= 100);
      sqlite.exec("BEGIN");
      try {
        const rows = await Promise.all(stmts.map((s) => s.run()));
        sqlite.exec("COMMIT");
        return rows;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };
  const db = await hostedDB(binding);
  await seed(db);
  let cookie = "";
  const visitor = appRouter.createCaller(
    await createContext(db, undefined, (v) => (cookie = v), true),
  );
  await visitor.login(demoAccounts[1]);
  const admin = appRouter.createCaller(
    await createContext(db, cookie, () => {}, true),
  );
  const { rooms, results } = await admin.admin.overview();
  assert.equal(rooms.length, 6);
  assert.ok(results.length >= 25);
  const h = await admin.admin.add({
    name: "Hosted",
    rows: 8,
    cols: 9,
    price: 375,
    format: "IMAX",
  });
  assert.deepEqual(await admin.admin.remove({ id: h.id }), { id: h.id });
});
