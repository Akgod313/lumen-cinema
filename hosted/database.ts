import { drizzle } from "drizzle-orm/sqlite-proxy";
import { seed } from "../src/server/seed";

type Prepared = {
  bind(...args: unknown[]): Prepared;
  run(): Promise<unknown>;
  raw(): Promise<unknown[][]>;
};
export type Binding = {
  prepare(query: string): Prepared;
  batch(statements: Prepared[]): Promise<unknown[]>;
};
export async function hostedDB(binding: Binding) {
  const prepare = (sql: string, params: unknown[]) => {
    const stmt = binding.prepare(sql);
    return params.length ? stmt.bind(...params) : stmt;
  };
  const db = drizzle(
    async (sql, params, method) => {
      const stmt = prepare(sql, params);
      if (method === "run") {
        await stmt.run();
        return { rows: [] };
      }
      const rows = await stmt.raw();
      return { rows: method === "get" ? rows[0] : rows };
    },
    async (batch) => {
      // Batches keep test payments atomic with their admissions and support seed writes.
      if (batch.some((q) => q.method !== "run"))
        throw new Error("Only batched writes are supported");
      await binding.batch(batch.map((q) => prepare(q.sql, q.params)));
      return batch.map(() => ({ rows: [] }));
    },
  );
  await seed(db);
  return db;
}
