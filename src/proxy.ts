import { clerkMiddleware } from "@clerk/nextjs/server";

import {
  NextResponse,
  type NextRequest,
  type NextFetchEvent,
} from "next/server";
import { usesClerk } from "./server/auth-mode";

const clerk = clerkMiddleware();
export default function proxy(req: NextRequest, event: NextFetchEvent) {
  return usesClerk() ? clerk(req, event) : NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
