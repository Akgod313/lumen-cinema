import { createTRPCClient, httpLink, isTRPCClientError } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/router";
export type Result = inferRouterOutputs<AppRouter>;
export type Program = Result["program"];
export type Screening = Program["shows"][number];
export const api = createTRPCClient<AppRouter>({
  links: [
    httpLink({
      url: "/api/trpc",
      fetch: (url, options) => fetch(url, { ...options, cache: "no-store" }),
    }),
  ],
});
export function errorCode(error: unknown) {
  return isTRPCClientError<AppRouter>(error) ? error.data?.code : undefined;
}
export function message(error: unknown) {
  if (!error) return "";
  const text = error instanceof Error ? error.message : "Please try again.";
  return text.startsWith("[")
    ? "Check the submitted values and try again."
    : text;
}
