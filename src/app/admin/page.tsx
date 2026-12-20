import { redirect } from "next/navigation";
import { nextAccess } from "@/server/next-auth";
import HomeView from "@/components/NextCinema";

export default async function Admin() {
  const access = await nextAccess();
  if ((await access.user())?.role !== "admin") redirect("/");
  return <HomeView admin />;
}
