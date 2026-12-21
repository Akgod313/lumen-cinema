import { cloud, type CloudEnv } from "../src/server/supabase";
import { type Binding, hostedDB } from "./database";
import { handler, tokenFrom } from "../src/server/http";
import { getUser } from "../src/server/auth";

// Injected by build.mjs to ship without a separate asset service.
declare const BUNDLE: Record<string, [string, string]>;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lumen — Cinema tickets</title><link rel="icon" href="/mark.svg?v=9"><link rel="preload" as="font" type="font/woff2" crossorigin href="/fonts/space-grotesk.woff2">
<link rel="stylesheet" href="/cinema.css?v=9"><link rel="preload" as="image" href="/art/interstellar-wide.webp">
</head><body><div id="app"></div><script type="module" src="/client.js?v=9"></script></body></html>`;
export default {
  async fetch(
    request: Request,
    env: CloudEnv & { DB: Binding; LUMEN_DEMO?: string },
  ) {
    const url = new URL(request.url),
      path = url.pathname;
    if (Object.hasOwn(BUNDLE, path)) {
      const [type, b64] = BUNDLE[path];
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return new Response(bytes, {
        headers: {
          "Content-Type": type,
          "Cache-Control": "private, max-age=300",
        },
      });
    }
    // A new public deployment must never enable shared accounts by default.
    const demo = env.LUMEN_DEMO === "true";
    if (path.startsWith("/api/trpc/"))
      return handler(request, cloud(env) ?? (await hostedDB(env.DB)), demo);
    if (path === "/admin") {
      const user = await getUser(
        cloud(env) ?? (await hostedDB(env.DB)),
        tokenFrom(request),
        demo,
      );
      if (user?.role !== "admin")
        return Response.redirect(new URL("/", url), 302);
    } else if (path !== "/" && path !== "/business")
      return new Response("Not found", { status: 404 });
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  },
};
