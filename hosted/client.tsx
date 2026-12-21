// Browser entry used by the private Worker build. Next.js uses src/app instead.
import { createRoot } from "react-dom/client";
import CinemaApp from "../src/components/CinemaApp";
createRoot(document.getElementById("app")!).render(
  <CinemaApp admin={["/admin", "/business"].includes(location.pathname)} />,
);
