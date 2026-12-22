import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  drizzle,
  type AsyncBatchRemoteCallback,
} from "drizzle-orm/sqlite-proxy";
import { seed } from "./seed";

type Statement = Parameters<AsyncBatchRemoteCallback>[0][number];
function open(file: string) {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const conn = new DatabaseSync(file);
  conn.exec(
    "PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;",
  );
  const atomic = <T>(fn: () => T) => {
    conn.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      conn.exec("COMMIT");
      return result;
    } catch (e) {
      conn.exec("ROLLBACK");
      throw e;
    }
  };
  atomic(() => {
    conn.exec("CREATE TABLE IF NOT EXISTS _migrations(file TEXT PRIMARY KEY)");
    const dir = path.join(process.cwd(), "drizzle");
    for (const entry of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      if (conn.prepare("SELECT 1 FROM _migrations WHERE file=?").get(entry))
        continue;
      conn.exec(readFileSync(path.join(dir, entry), "utf8"));
      conn.prepare("INSERT INTO _migrations VALUES (?)").run(entry);
    }
  });
  function execute({ sql, params, method }: Statement) {
    const stmt = conn.prepare(sql);
    const args = params as SQLInputValue[];
    if (method === "run") {
      stmt.run(...args);
      return { rows: [] };
    }
    stmt.setReturnArrays(true);
    const rows = stmt.all(...args) as unknown as unknown[][];
    return { rows: method === "get" ? rows[0] : rows };
  }
  const db = drizzle(
    async (sql, params, method) => execute({ sql, params, method }),
    async (batch) => atomic(() => batch.map(execute)),
  );
  return { db, close: () => conn.close() };
}
export function openTestDatabase(file = ":memory:") {
  return open(file);
}
const local = globalThis as typeof globalThis & {
  lumenStoresV10?: Map<string, Promise<ReturnType<typeof open>["db"]>>;
};
export const clerkDatabase = path.join(
  process.cwd(),
  "data",
  "clerk-development.sqlite",
);
export async function getDB(
  file = process.env.LUMEN_DB ||
    path.join(process.cwd(), "data", "lumen.sqlite"),
) {
  const stores = (local.lumenStoresV10 ??= new Map());
  const current = stores.get(file);
  if (current) return current;
  const { db, close } = open(file);
  const ready = seed(db)
    .then(() => db)
    .catch((error) => {
      stores.delete(file);
      close();
      throw error;
    });
  stores.set(file, ready);
  return ready;
}
