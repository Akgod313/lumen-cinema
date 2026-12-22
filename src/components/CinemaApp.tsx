"use client";
import { MotionLayer } from "./Motion";
import { Widget } from "./Identity";
import { tint, venuePath } from "@/lib/brand";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import {
  QueryClientProvider,
  QueryClient,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import type { PublicUser } from "@/server/schema";
import { api, message, type Screening } from "@/lib/api";
import {
  allSeats,
  filmById,
  date,
  type Film,
  type Ticket,
} from "@/lib/catalog";
import { Movies, Details, SearchBox } from "./Movies";
import { Header, Spinner, Notice, Logo } from "./UI";
import { Login } from "./Login";
import { Cinemas, Showtimes, type FindShow } from "./Showtimes";
import { Confirmed, MyTickets } from "./Tickets";
const Booking = lazy(() => import("./Booking"));
const Dashboard = lazy(() => import("./admin/Dashboard"));
type Section = "movies" | "cinemas" | "tickets";
type Page =
  | { kind: Section }
  | { kind: "shows"; criteria: FindShow }
  | {
      kind: "book";
      selection: Screening;
      criteria: FindShow;
      restoredSeats?: string[];
      restoredCategory?: string;
    }
  | { kind: "confirmed"; ticket: Ticket; owner: string };
type ClerkControls = {
  ready: boolean;
  sessionId: string | null;
  open: (register: boolean) => void;
  logout: () => Promise<unknown>;
  profile: () => void;
};
type Props = { admin?: boolean; clerk?: ClerkControls };
const pendingKey = "lumen.return";
export default function CinemaApp({ admin = false, clerk }: Props) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 1000 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Shell admin={admin} clerk={clerk} />
    </QueryClientProvider>
  );
}
function Shell({ admin, clerk }: Props) {
  const client = useQueryClient();
  const [page, setPage] = useState<Page>({ kind: "movies" }),
    [overlay, setOverlay] = useState<
      "search" | "login" | "register" | "tickets" | Film | null
    >(null);
  const [params] = useState(
    () =>
      new URLSearchParams(
        typeof window === "undefined" ? "" : window.location.search,
      ),
  );
  const widget = !admin && params.get("widget") === "1";
  const slug = params.get("venue") || undefined;
  const [mounted, ready] = useState(false);
  useEffect(() => ready(true), []);
  const { data: session, error } = useQuery({
    queryKey: clerk ? ["session", clerk.sessionId] : ["session"],
    enabled: !widget && (clerk?.ready ?? true),
    queryFn: () => api.me.query(),
    refetchInterval: 30000,
  });
  const user = session?.user || null;
  const alerts = useQuery({
    queryKey: ["inbox", user?.id],
    queryFn: () => api.inbox.query(),
    enabled: !!user && !admin && !widget,
    refetchInterval: 30000,
    retry: false,
  });
  const inbox = user && !alerts.error ? alerts.data : undefined;
  const [companyId] = useState(() =>
    typeof window === "undefined"
      ? undefined
      : new URLSearchParams(window.location.search).get("company") || undefined,
  );
  const { data: program, error: loadError } = useQuery({
    queryKey: ["program", companyId, slug],
    queryFn: () => api.program.query({ companyId, slug }),
    retry: false,
    refetchInterval: 30000,
    enabled: !admin,
  });
  useEffect(() => {
    if (admin || !program?.company.brand) return;
    const previous = document.title;
    document.title =
      program.company.name + " · " + program.company.city + " | Lumen";
    return () => {
      document.title = previous;
    };
  }, [
    admin,
    program?.company.name,
    program?.company.city,
    program?.company.brand,
  ]);
  const opened = useRef(false);
  useEffect(() => {
    if (!program || widget || admin || opened.current) return;
    opened.current = true;
    const target = params.get("show");
    if (!target) return;
    const selection = program.shows.find((s) => s.id === target);
    if (selection)
      setPage({
        kind: "book",
        selection,
        criteria: { film: selection.film ?? filmById(selection.movieId) },
      });
    window.history.replaceState(
      null,
      "",
      venuePath(program.company.id, program.company.slug),
    );
  }, [program, widget, admin, params]);
  const logout = useMutation({
    mutationFn: async () => {
      if (clerk) await clerk.logout();
      else await api.logout.mutate();
    },
    onSuccess: () => {
      client.clear();
      window.location.assign(
        !admin && program
          ? venuePath(program.company.id, program.company.slug)
          : "/",
      );
    },
  });
  useEffect(() => {
    if (
      !admin &&
      session &&
      ((!session.user && page.kind === "tickets") ||
        (page.kind === "confirmed" && session.user?.id !== page.owner))
    )
      setPage({ kind: "movies" });
  }, [admin, session, page]);
  useEffect(() => {
    if (admin) return;
    const key = window.location.hash.slice(1);
    if (key === "cinemas") setPage({ kind: "cinemas" });
    if (key === "register") login("register");
    if (key === "search") setOverlay("search");
    if (key === "tickets") setPage({ kind: "tickets" });
    if (key)
      window.history.replaceState(null, "", "/" + window.location.search);
  }, [admin]);
  function login(
    intent: "login" | "tickets" | "register",
    seats: string[] = [],
    category?: string,
  ) {
    if (!clerk) return setOverlay(intent);
    try {
      sessionStorage.setItem(
        pendingKey,
        JSON.stringify({
          at: Date.now(),
          admin,
          companyId: program?.company.id ?? companyId,
          intent,
          ...(page.kind === "book" && intent === "login"
            ? {
                show: page.selection.id,
                performanceId: page.selection.performanceId,
                seats,
                category,
              }
            : {}),
        }),
      );
    } catch {
      /* Storage may be disabled. Sign-in must still work. */
    }
    clerk.open(intent === "register");
  }
  useEffect(() => {
    if (!clerk || admin || widget || !session || !program) return;
    try {
      const data = sessionStorage.getItem(pendingKey);
      if (!data) return;
      sessionStorage.removeItem(pendingKey);
      const pending = JSON.parse(data);
      if (
        !Number.isFinite(pending.at) ||
        Date.now() - pending.at > 15 * 60 * 1000
      )
        return;
      if (user && pending.admin) {
        window.location.replace("/business");
        return;
      }
      if (
        user &&
        pending.companyId &&
        pending.companyId !== program.company.id
      ) {
        sessionStorage.setItem(pendingKey, data);
        window.location.replace(
          "/?company=" + encodeURIComponent(pending.companyId),
        );
        return;
      }
      if (pending.intent === "tickets" && user) setPage({ kind: "tickets" });
      const show = program.shows.find(
        (s) =>
          s.id === pending.show && s.performanceId === pending.performanceId,
      );
      if (show && Array.isArray(pending.seats)) {
        const restoredSeats = allSeats(show.hall)
          .filter((seat) => pending.seats.includes(seat))
          .slice(0, 10);
        setPage({
          kind: "book",
          selection: show,
          criteria: { film: show.film ?? filmById(show.movieId) },
          restoredSeats,
          restoredCategory: pending.category,
        });
      }
    } catch {
      /* Ignore invalid or unavailable browser storage. */
    }
  }, [admin, clerk, session, program, user, companyId]);
  const navigate = (p: Page) => {
    setOverlay(null);
    setPage(p);
    window.scrollTo({ top: 0 });
  };
  function go(section: Section) {
    if (admin) {
      window.location.assign("/#" + section);
      return;
    }
    if (section === "tickets" && !user) {
      login("tickets");
      return;
    }
    navigate({ kind: section });
  }
  function loggedIn(u: PublicUser) {
    client.setQueryData(["session"], { ...session, user: u });
    if (
      u.role === "admin" &&
      !admin &&
      !companyId &&
      !slug &&
      page.kind !== "book"
    ) {
      window.location.assign("/admin");
      return;
    }
    if (overlay === "tickets") navigate({ kind: "tickets" });
    setOverlay(null);
  }
  function book(film: Film, format?: string) {
    navigate({ kind: "shows", criteria: { film, format } });
  }
  const close = () => setOverlay(null);
  if (widget && mounted)
    return loadError ? (
      <p className="empty">This programme is unavailable.</p>
    ) : program ? (
      <Widget program={program} />
    ) : (
      <Spinner />
    );
  return (
    <div
      style={{
        display: "contents",
        ...(!admin && program?.company.brand
          ? tint(program.company.brand)
          : {}),
      }}
    >
      <MotionLayer quiet={page.kind === "book" || !!overlay}>
        <Header
          updates={
            (inbox?.updates.length ?? 0) +
            (inbox?.soon ?? 0) +
            (inbox?.waiting.filter((w) => w.free > 0).length ?? 0)
          }
          company={program?.company}
          city={program?.company.city}
          user={user}
          active={
            admin
              ? "admin"
              : page.kind === "cinemas" ||
                  ("criteria" in page && page.criteria.room)
                ? "cinemas"
                : page.kind === "tickets"
                  ? "tickets"
                  : "movies"
          }
          go={go}
          search={() =>
            admin ? window.location.assign("/#search") : setOverlay("search")
          }
          onLogin={() => login("login")}
          onProfile={clerk?.profile}
          onLogout={() => logout.mutate()}
        />
        {(program?.company.brand?.headline ||
          (program && program.company.id !== "lumen")) &&
          !admin &&
          page.kind !== "tickets" &&
          program &&
          !loadError && (
            <div className="venue-banner">
              <span>
                {program.company.brand?.headline || program.company.name}
              </span>
              <span>{program.company.city} · Powered by Lumen</span>
            </div>
          )}
        <Notice>{message(error || loadError || logout.error)}</Notice>
        {error && clerk?.sessionId && (
          <button className="link m-4" onClick={() => logout.mutate()}>
            Sign out of Clerk
          </button>
        )}
        <Suspense fallback={<Spinner />}>
          {admin ? (
            error ? null : user ? (
              <Dashboard key={user.id} />
            ) : session ? (
              <main className="wrap page">
                <section className="biz-welcome">
                  <span className="eyebrow">Lumen Business</span>
                  <h1>Run your cinema with Lumen</h1>
                  <p className="muted">
                    Create a private workspace, set up your halls and manage
                    bookings with your team.
                  </p>
                  <div className="biz-actions">
                    <button
                      className="primary"
                      onClick={() => login("register")}
                    >
                      Create account
                    </button>
                    <button
                      className="secondary"
                      onClick={() => login("login")}
                    >
                      Sign in
                    </button>
                  </div>
                  <p className="hint">
                    Have an invitation? Sign in or create an account, then
                    choose Join a team.
                  </p>
                </section>
              </main>
            ) : (
              <Spinner />
            )
          ) : (companyId || slug) &&
            page.kind !== "tickets" &&
            page.kind !== "confirmed" &&
            (!program || loadError) ? (
            loadError ? (
              <main className="wrap page">
                <a className="link" href="/">
                  Return to Lumen
                </a>
              </main>
            ) : (
              <Spinner />
            )
          ) : page.kind === "movies" ? (
            <Movies
              book={book}
              inspect={(f) => setOverlay(f)}
              program={program}
            />
          ) : page.kind === "confirmed" && user?.id === page.owner && !error ? (
            <Confirmed
              ticket={page.ticket}
              done={() => go("movies")}
              tickets={() => go("tickets")}
            />
          ) : page.kind === "tickets" && user && !error ? (
            <MyTickets
              inbox={inbox}
              inboxError={message(alerts.error)}
              browse={() => go("movies")}
              userId={user.id}
            />
          ) : page.kind === "book" && program ? (
            <Booking
              key={page.selection.id}
              company={program.company}
              show={page.selection}
              user={user}
              initialSeats={page.restoredSeats}
              initialCategory={page.restoredCategory}
              signIn={(seats, category) => login("login", seats, category)}
              back={() =>
                navigate({
                  kind: "shows",
                  criteria: {
                    ...page.criteria,
                    day: date(page.selection.start),
                  },
                })
              }
              success={(ticket) => {
                void client.invalidateQueries({ queryKey: ["program"] });
                void client.invalidateQueries({ queryKey: ["inbox"] });
                void client.invalidateQueries({ queryKey: ["tickets"] });
                if (user)
                  navigate({ kind: "confirmed", ticket, owner: user.id });
              }}
            />
          ) : page.kind === "shows" && program ? (
            <Showtimes
              inbox={inbox}
              signedIn={!!user}
              signIn={() => login("login")}
              program={program}
              criteria={page.criteria}
              choose={(selection, format) =>
                navigate({
                  kind: "book",
                  criteria: { ...page.criteria, format },
                  selection,
                })
              }
              back={() => go(page.criteria.film ? "movies" : "cinemas")}
            />
          ) : page.kind === "cinemas" && program ? (
            <Cinemas
              program={program}
              choose={(room) => navigate({ kind: "shows", criteria: { room } })}
            />
          ) : (
            !error && !loadError && <Spinner />
          )}
        </Suspense>
        {!admin && page.kind !== "book" && (
          <footer className="wrap end-credits">
            <Logo />
            <span>{program?.company.city} · All showtimes in IST</span>
            <div>
              <a href="/business">Lumen Business</a>
              <button onClick={() => go("cinemas")}>Venues</button>
              <button onClick={() => go("tickets")}>My tickets</button>
              {!user && (
                <button onClick={() => login("register")}>
                  Create account
                </button>
              )}
            </div>
          </footer>
        )}
        {overlay === "search" && (
          <SearchBox
            program={program}
            close={close}
            pick={(f) => setOverlay(f)}
          />
        )}
        {!clerk &&
          (overlay === "login" ||
            overlay === "tickets" ||
            (overlay === "register" && !user)) && (
            <Login
              initialRegister={overlay === "register"}
              demo={session?.demo ?? false}
              close={close}
              done={loggedIn}
            />
          )}
        {overlay && typeof overlay === "object" && (
          <Details film={overlay} close={close} book={book} />
        )}
      </MotionLayer>
    </div>
  );
}
