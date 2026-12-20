// A secondary build for a private Cloudflare Worker. The local app runs alone
// under Next.js and never needs a Cloudflare account or environment variables.
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";
const options = {
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
};
const assets = {};
const add = (url, mime, bytes) => {
  assets[url] = [mime, Buffer.from(bytes).toString("base64")];
};
for (const file of await fs.readdir("public", { recursive: true })) {
  const mime = {
    ".woff2": "font/woff2",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".txt": "text/plain",
  }[path.extname(file)];
  if (mime)
    add(
      "/" + file.replaceAll("\\", "/"),
      mime,
      await fs.readFile(path.join("public", file)),
    );
}
const result = await build({
  ...options,
  entryPoints: ["hosted/client.tsx"],
  write: false,
});
add(
  "/client.js",
  "text/javascript; charset=utf-8",
  result.outputFiles[0].contents,
);
const source = path.resolve("src/app/globals.css");
const css = await postcss([tailwindcss({ optimize: true })]).process(
  await fs.readFile(source, "utf8"),
  { from: source },
);
add("/cinema.css", "text/css; charset=utf-8", css.css);
await fs.rm("dist/server", { recursive: true, force: true });
await build({
  ...options,
  entryPoints: ["hosted/worker.ts"],
  outfile: "dist/server/index.js",
  banner: { js: "const BUNDLE=" + JSON.stringify(assets) + ";" },
});
