"use client";
import { useAuth, useClerk } from "@clerk/nextjs";
import CinemaApp from "./CinemaApp";

export default function ClerkCinema({ admin }: { admin: boolean }) {
  const { isLoaded, sessionId } = useAuth();
  const clerk = useClerk();
  return (
    <CinemaApp
      admin={admin}
      clerk={{
        sessionId: sessionId ?? null,
        ready: isLoaded,
        open: (register) =>
          window.location.assign(register ? "/sign-up" : "/sign-in"),
        logout: () => clerk.signOut({ redirectUrl: "/" }),
        profile: () => clerk.openUserProfile(),
      }}
    />
  );
}
