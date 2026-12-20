import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import "./globals.css";
import { usesClerk } from "@/server/auth-mode";
export const metadata: Metadata = {
  icons: { icon: "/mark.svg" },
  title: "Lumen — Cinema tickets",
  description: "Choose a movie and check the view from your seat in 3D.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {usesClerk() ? (
          <ClerkProvider
            signInUrl="/sign-in"
            signUpUrl="/sign-up"
            appearance={{
              variables: {
                colorPrimary: "#efc685",
                colorPrimaryForeground: "#261607",
                colorBackground: "#20181a",
                colorForeground: "#fff5e7",
                colorMutedForeground: "#d1bfb5",
                colorInput: "#130e10",
                colorInputForeground: "#fff5e7",
                colorNeutral: "#f2dfd0",
                fontFamily: "Manrope, sans-serif",
                borderRadius: "12px",
              },
              elements: {
                cardBox: { border: "1px solid #dfb98452" },
                headerTitle: {
                  fontFamily: "Cormorant, Georgia, serif",
                  fontSize: "2rem",
                },
              },
            }}
          >
            {children}
          </ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
