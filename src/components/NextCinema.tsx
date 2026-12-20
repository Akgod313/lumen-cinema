import { usesClerk } from "@/server/auth-mode";
import CinemaApp from "./CinemaApp";
import ClerkCinema from "./ClerkCinema";

export default function NextCinema({ admin = false }: { admin?: boolean }) {
  return usesClerk() ? (
    <ClerkCinema admin={admin} />
  ) : (
    <CinemaApp admin={admin} />
  );
}
