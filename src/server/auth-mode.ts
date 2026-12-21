// Next.js only. The separately bundled public Worker keeps its own auth.
export function usesClerk() {
  const mode = process.env.LUMEN_AUTH;
  if (!mode || mode === "lumen") return false;
  if (process.env.VERCEL === "1")
    throw new Error(
      "Use Lumen authentication on Vercel. Clerk development keys are local only.",
    );
  if (mode !== "clerk") throw new Error("Unknown LUMEN_AUTH setting");
  if (
    !process.env.CLERK_SECRET_KEY?.startsWith("sk_test_") ||
    !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_")
  )
    throw new Error(
      "Local Clerk mode requires both development keys in .env.local",
    );
  return true;
}
