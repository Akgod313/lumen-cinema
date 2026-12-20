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
                colorPrimary: "#4DFFBC",
                colorPrimaryForeground: "#0D0D0F",
                colorBackground: "#161619",
                colorForeground: "#F2F2F2",
                colorMutedForeground: "#A1A1A6",
                colorInput: "#0E0E10",
                colorInputForeground: "#F2F2F2",
                colorDanger: "#FF4D4D",
                colorNeutral: "#D9D9D9",
                fontFamily: "Space, sans-serif",
                borderRadius: "4px",
              },
              elements: {
                cardBox: { border: "1px solid #2A2A30" },
                headerTitle: {
                  fontFamily: "Space, sans-serif",
                  fontSize: "1.5rem",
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
