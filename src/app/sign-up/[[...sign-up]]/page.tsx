import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { usesClerk } from "@/server/auth-mode";
import { Logo, Spinner } from "@/components/UI";

export default function SignUpPage() {
  if (!usesClerk()) redirect("/");
  return (
    <main className="member-page">
      <Logo />
      <Suspense fallback={<Spinner />}>
        <SignUp
          initialValues={{ phoneNumber: "+91" }}
          fallbackRedirectUrl="/"
        />
      </Suspense>
      <a href="/" className="link">
        Back to movies
      </a>
    </main>
  );
}
