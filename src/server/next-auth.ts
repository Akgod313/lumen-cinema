import { auth, currentUser } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { clerkProfile } from "./clerk-profile";
import { clerkDatabase, getDB } from "./local";
import { cloud, type CloudEnv } from "./supabase";
import { cookieName, getUser } from "./auth";
import { usesClerk } from "./auth-mode";

export async function nextAccess() {
  if (usesClerk()) {
    const db = await getDB(clerkDatabase);
    const user = async () => {
      const { userId, actor } = await auth();
      if (!userId || actor) return null;
      return clerkProfile(db, userId, currentUser);
    };
    return { db, demo: false, user, clerk: user };
  }
  const db = cloud(process.env as CloudEnv) ?? (await getDB());
  const demo = process.env.LUMEN_DEMO !== "false";
  return {
    db,
    demo,
    clerk: undefined,
    user: async () =>
      getUser(db, (await cookies()).get(cookieName)?.value, demo),
  };
}
