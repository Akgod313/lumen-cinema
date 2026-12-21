import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { usesClerk } from "@/server/auth-mode";
import { Logo, Spinner } from "@/components/UI";

export default function SignInPage() {
  if (!usesClerk()) redirect("/");
  return (
    <main className="member-page">
      <Logo />
      <Suspense fallback={<Spinner />}>
        <SignIn fallbackRedirectUrl="/" />
      </Suspense>
      <div className="member-help">
        <p className="muted">
          For Indian numbers, select India (+91). If SMS is unavailable, use
          Google or email.
        </p>
        <a href="/" className="link">
          Back to movies
        </a>
      </div>
    </main>
  );
}
