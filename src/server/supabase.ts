import type { DB } from "./seed";

export interface CloudEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  LUMEN_SERVER_KEY?: string;
}
export class SupabaseStore {
  constructor(private readonly config: Required<CloudEnv>) {}
  async call<T>(op: string, p: object): Promise<T> {
    const c = this.config;
    const response = await fetch(c.SUPABASE_URL + "/rest/v1/rpc/lumen_api", {
      method: "POST",
      headers: {
        apikey: c.SUPABASE_PUBLISHABLE_KEY,
        "x-lumen-key": c.LUMEN_SERVER_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({ op, p }),
      // Older Worker runtimes reject "error". Never forward credentials to a redirect.
      redirect: "manual",
      cache: "no-store",
    });
    if (response.status >= 300 && response.status < 400)
      throw new Error("Unexpected database redirect");
    if (!response.ok) {
      const code = (await response.json().catch(() => null))?.code;
      if (code === "23505" || code === "23503") throw new BookingConflict();
      throw new Error(
        "Database request failed for " + op + " (" + response.status + ")",
      );
    }
    return (await response.json()) as T;
  }
}
export class BookingConflict extends Error {}
export function cloud(env: CloudEnv) {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, LUMEN_SERVER_KEY } = env;
  if (
    [SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, LUMEN_SERVER_KEY].every(
      (value) => value === undefined,
    )
  )
    return;
  if (
    !SUPABASE_URL?.trim() ||
    !SUPABASE_PUBLISHABLE_KEY?.trim() ||
    !LUMEN_SERVER_KEY?.trim()
  )
    throw new Error("Incomplete Supabase configuration");
  let url: URL;
  try {
    url = new URL(SUPABASE_URL);
  } catch {
    throw new Error("Invalid Supabase URL");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw new Error(
      "Invalid Supabase URL. Use HTTPS or a local development endpoint.",
    );
  return new SupabaseStore({
    SUPABASE_URL: url.href.replace(/\/+$/, ""),
    SUPABASE_PUBLISHABLE_KEY: SUPABASE_PUBLISHABLE_KEY.trim(),
    LUMEN_SERVER_KEY: LUMEN_SERVER_KEY.trim(),
  });
}

export type Store = DB | SupabaseStore;
export async function query<T>(
  store: Store,
  op: string,
  params: object,
  local: (db: DB) => PromiseLike<T>,
): Promise<T> {
  if (store instanceof SupabaseStore) return store.call<T>(op, params);
  return local(store);
}
