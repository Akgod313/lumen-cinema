// Accept both Next.js and preview-runner flags.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const resolve = createRequire(import.meta.url).resolve;
if (process.argv.includes("--classic")) process.env.LUMEN_AUTH = "lumen";
const args = process.argv
  .slice(2)
  .filter((s) => s !== "--strictPort" && s !== "--classic")
  .map((s) => (s === "--host" ? "--hostname" : s));
const child = spawn(
  process.execPath,
  [
    "--use-system-ca",
    resolve("next/dist/bin/next"),
    "dev",
    "--webpack",
    ...args,
  ],
  { stdio: "inherit" },
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => (process.exitCode = code ?? 0));
