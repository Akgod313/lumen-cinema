import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter, createContext } from "./router";
import { cookieName, maxAge } from "./auth";
import { type Store } from "./supabase";
import type { PublicUser } from "./schema";
export const tokenFrom = (req: Request) =>
  req.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
export function handler(
  req: Request,
  db: Store,
  demo: boolean,
  clerk?: () => Promise<PublicUser | null>,
) {
  if (
    req.method === "POST" &&
    (req.headers.get("sec-fetch-site") === "cross-site" ||
      !req.headers.get("content-type")?.includes("application/json"))
  )
    return new Response("Forbidden", { status: 403 });
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: async ({ resHeaders }) => {
      resHeaders.set("Cache-Control", "private, no-store");
      const secure =
        new URL(req.url).protocol === "https:" ||
        req.headers.get("x-forwarded-proto") === "https";
      return createContext(
        db,
        tokenFrom(req),
        (token) =>
          resHeaders.append(
            "Set-Cookie",
            `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${token ? maxAge : 0}${secure ? "; Secure" : ""}`,
          ),
        demo,
        clerk ? ((await clerk()) ?? null) : undefined,
      );
    },
  });
}
