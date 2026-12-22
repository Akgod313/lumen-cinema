import { Operations, LaunchGuide } from "./Operations";
import { Inbox } from "lucide-react";
import { Audience } from "./Audience";
import { Heart } from "lucide-react";
import { Branding } from "./Branding";
import { Palette } from "lucide-react";
import { Finance } from "./Finance";
import { Wallet } from "lucide-react";
import { CheckIn } from "./CheckIn";
import { ScanLine } from "lucide-react";
import { CancelBooking } from "../CancelBooking";
import { Programme } from "./Programme";
import { CalendarDays } from "lucide-react";
import { WorkspaceHome, BookingPage, Team, type Workspace } from "./Workspace";
import { displayContact } from "@/lib/contact";
import { capacity } from "@/lib/seatPlan";
import { useState } from "react";
import {
  useQuery,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  BarChart3,
  Armchair,
  Ticket,
  IndianRupee,
  UsersRound,
  Search,
  Building2,
  UserPlus,
} from "lucide-react";
import { api, message } from "@/lib/api";
import { date, time, filmById, money, bySeat } from "@/lib/catalog";
import { Spinner, Notice, Select } from "../UI";
import { HallManager } from "./HallManager";
import { matchesBooking } from "./search";
import {
  programmeMetrics,
  occupancy,
  type OverviewData as Data,
} from "./metrics";
const tabs = [
  "Overview",
  "Seat bookings",
  "Cinema halls",
  "Events",
  "Check-in",
  "Finance",
  "Audience",
  "Operations",
  "Branding",
  "Team",
] as const;
export default function Dashboard() {
  // Keep business reports isolated when the active account changes in another tab.
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <WorkspaceHome>
        {(w) => <DashboardView key={w.id + w.role} workspace={w} />}
      </WorkspaceHome>
    </QueryClientProvider>
  );
}
function DashboardView({ workspace: w }: { workspace: Workspace }) {
  const companyId = w.id,
    canManage = w.role !== "analyst";
  const [tab, setTab] = useState<(typeof tabs)[number]>("Overview");
  const [selection, inspect] = useState({ hall: "", movie: "" });
  const { data, error } = useQuery({
    queryKey: ["overview", companyId],
    queryFn: () => api.admin.overview.query({ companyId }),
    retry: false,
    refetchInterval: 10000,
  });
  return (
    <>
      <aside className="tabs" aria-label="Administration">
        <span className="eyebrow">Lumen Business</span>
        <div className="biz-identity">
          <b>{w.name}</b>
          <span className="hint">
            {w.city} · {w.role}
          </span>
        </div>
        {tabs.map((t, i) => {
          if (
            (!canManage && t !== "Overview" && t !== "Audience") ||
            ((t === "Team" || t === "Branding") && w.role !== "owner")
          )
            return null;
          const Icon = [
            BarChart3,
            Ticket,
            Building2,
            CalendarDays,
            ScanLine,
            Wallet,
            Heart,
            Inbox,
            Palette,
            UserPlus,
          ][i];
          return (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t);
                window.scrollTo(0, 0);
              }}
            >
              <Icon size={18} />
              {t}
            </button>
          );
        })}
      </aside>
      {data && !error && (
        <BookingPage workspace={w} hasHalls={!!data.rooms.length} />
      )}
      {tab !== "Events" && tab !== "Cinema halls" && (
        <h1>{tab === "Overview" ? "Overview" : tab}</h1>
      )}
      {data && !error && tab === "Overview" && canManage && (
        <LaunchGuide data={data} workspace={w} go={setTab} />
      )}
      <Notice>{message(error)}</Notice>
      {error ? null : data ? (
        tab === "Operations" ? (
          <Operations workspace={w} />
        ) : tab === "Audience" ? (
          <Audience workspace={w} />
        ) : tab === "Branding" ? (
          <Branding workspace={w} />
        ) : tab === "Finance" ? (
          <Finance companyId={companyId} />
        ) : tab === "Check-in" ? (
          <CheckIn companyId={companyId} />
        ) : tab === "Events" ? (
          <Programme
            data={data}
            companyId={companyId}
            published={w.published}
          />
        ) : tab === "Team" ? (
          <Team workspace={w} />
        ) : tab === "Overview" &&
          canManage &&
          w.id !== "lumen" &&
          !data.upcoming.length ? null : tab === "Overview" &&
          !data.rooms.length ? (
          <section className="biz-empty panel">
            <Building2 size={34} />
            <h2>
              {canManage
                ? "Add your first cinema hall"
                : "Waiting for the first hall"}
            </h2>
            <p className="muted">
              Your workspace is private.{" "}
              {canManage
                ? "Start with regular rows or import a seating plan. Review prices before opening bookings."
                : "Reports will appear once a manager sets up the venue."}
            </p>
            {canManage && (
              <button
                className="primary"
                onClick={() => setTab("Cinema halls")}
              >
                Set up halls
              </button>
            )}
          </section>
        ) : tab === "Overview" && !data.upcoming.length && canManage ? (
          <section className="biz-empty panel">
            <CalendarDays size={34} />
            <h2>Plan your programme</h2>
            <p className="muted">
              Add a movie or event, choose a hall and set your ticket
              categories.
            </p>
            <button className="primary" onClick={() => setTab("Events")}>
              Manage events
            </button>
          </section>
        ) : tab === "Overview" ? (
          <Overview
            canManage={canManage}
            data={data}
            inspect={(hall, movie = "") => {
              inspect({ hall, movie });
              setTab("Seat bookings");
              window.scrollTo(0, 0);
            }}
          />
        ) : tab === "Seat bookings" ? (
          data.rooms.length ? (
            <Breakdown companyId={companyId} data={data} initial={selection} />
          ) : (
            <p className="empty">Add a cinema hall to view its bookings.</p>
          )
        ) : (
          <HallManager companyId={companyId} data={data} />
        )
      ) : (
        <Spinner />
      )}
    </>
  );
}
function Overview({
  canManage,
  data,
  inspect,
}: {
  data: Data;
  canManage: boolean;
  inspect: (hall: string, movie?: string) => void;
}) {
  const { upcoming, rooms } = data;
  if (!upcoming.length)
    return (
      <p className="empty">
        No upcoming shows. Reports will appear when shows are scheduled.
      </p>
    );
  const { overall, halls, movies, days, seats } = programmeMetrics(data);
  const cards = [
    {
      label: "Booking value",
      value: money(overall.revenue),
      icon: IndianRupee,
    },
    {
      label: "Occupancy",
      value: occupancy(overall) + "%",
      icon: UsersRound,
    },
    {
      label: "Active halls",
      value: [...halls.values()].filter((hall) => hall.shows > 0).length,
      icon: Building2,
    },
    { label: "Seats booked", value: overall.sold, icon: Armchair },
  ];
  const peak = Math.max(1, ...days.values());
  return (
    <>
      <p className="muted mb-5">
        Upcoming shows · {date(upcoming[0].start)} to{" "}
        {date(upcoming[upcoming.length - 1].start)} · IST
      </p>
      <section className="stats">
        {cards.map(({ label, value, icon: Icon }) => (
          <article className="panel" key={label}>
            <span>
              <Icon size={19} />
              {label}
            </span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>
      <dl className="panel programme-capacity">
        <div>
          <dt>Bookings</dt>
          <dd>{overall.bookings}</dd>
        </div>
        <div>
          <dt>Physical seats</dt>
          <dd>{seats.toLocaleString("en-IN")}</dd>
        </div>
        <div>
          <dt>Upcoming shows</dt>
          <dd>{overall.shows}</dd>
        </div>
        <div>
          <dt>Available tickets</dt>
          <dd>
            {(overall.capacity - overall.sold).toLocaleString("en-IN")}{" "}
            <small>of {overall.capacity.toLocaleString("en-IN")}</small>
          </dd>
        </div>
      </dl>
      <div className="charts">
        <section className="panel">
          <h3>Occupancy by hall</h3>
          {canManage && (
            <p className="hint">Select a hall to inspect its bookings.</p>
          )}
          {rooms.map((h) => {
            const rate = occupancy(halls.get(h.id)!);
            return (
              <button
                disabled={!canManage}
                className="hbar"
                key={h.id}
                onClick={() => inspect(h.id)}
              >
                <span>
                  {h.name}
                  <b>{rate}%</b>
                </span>
                <div>
                  <i style={{ width: rate + "%" }} />
                </div>
              </button>
            );
          })}
        </section>
        <section className="panel">
          <h3>Booking value by show date</h3>
          <p className="hint">Total value of confirmed tickets</p>
          <div className="vbars">
            <div className="chart-grid" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} />
              ))}
            </div>
            {[...days].map(([d, revenue]) => (
              <div key={d}>
                <b>{money(revenue)}</b>
                <i
                  style={{
                    height: (revenue / peak) * 75 + "%",
                  }}
                />
                <small>{d.split(",").at(-1)}</small>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="panel table-panel">
        <div className="table-heading">
          <h3>Event performance</h3>
          {canManage && (
            <p className="muted">Select an event to inspect its bookings.</p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="movie-performance">
            <thead>
              <tr>
                <th>Title</th>
                <th>Shows</th>
                <th>Bookings</th>
                <th>Seats sold</th>
                <th>Occupancy</th>
                <th>Booking value</th>
              </tr>
            </thead>
            <tbody>
              {movies.map(([id, stats]) => (
                <tr key={id}>
                  <td>
                    <button
                      disabled={!canManage}
                      className="link"
                      onClick={() =>
                        inspect(
                          data.upcoming.find((s) => s.movieId === id)?.hall
                            .id ?? "",
                          id,
                        )
                      }
                    >
                      {data.upcoming.find((s) => s.movieId === id)?.film
                        ?.title ??
                        data.library.find((e) => e.id === id)?.details.title ??
                        filmById(id).title}
                    </button>
                  </td>
                  <td>{stats.shows}</td>
                  <td>{stats.bookings}</td>
                  <td>
                    {stats.sold} / {stats.capacity}
                  </td>
                  <td>{occupancy(stats)}%</td>
                  <td>{money(stats.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
function Breakdown({
  companyId,
  data,
  initial,
}: {
  data: Data;
  companyId: string;
  initial: { hall: string; movie: string };
}) {
  const [filter, change] = useState(""),
    [hallId, setHall] = useState(initial.hall),
    [movieId, setMovie] = useState(initial.movie),
    [day, setDay] = useState(""),
    [start, setStart] = useState(0);
  const room = data.rooms.find((h) => h.id === hallId) ?? data.rooms[0];
  const upcoming = data.upcoming.filter((s) => s.hall.id === room.id);
  const scheduled = new Set(upcoming.map((s) => s.start));
  const past = data.results
    .filter((r) => r.hallId === room.id && !scheduled.has(r.start))
    .sort((a, b) => b.start - a.start);
  const options = [...upcoming, ...past];
  const movies = [...new Set(options.map((s) => s.movieId))];
  const matches = options.filter((s) => !movieId || s.movieId === movieId);
  const dayLabel = (start: number) =>
    date(start, { day: "numeric", month: "short", year: "numeric" });
  const days = [...new Set(matches.map((s) => dayLabel(s.start)))];
  const selectedDay = days.includes(day) ? day : days[0];
  const shows = matches.filter((s) => dayLabel(s.start) === selectedDay);
  const active = shows.find((s) => s.start === start) ?? shows[0];
  const { data: rows, error } = useQuery({
    queryKey: ["breakdown", companyId, room.id, active?.start],
    enabled: !!active,
    queryFn: () =>
      api.admin.breakdown.query({
        companyId,
        hallId: room.id,
        start: active.start,
      }),
    refetchInterval: 5000,
  });
  const bookingCount = new Set(rows?.map((r) => r.bookingId)).size;
  const visible = rows
    ?.filter(matchesBooking(filter))
    .sort((a, b) => bySeat(a.seat, b.seat));
  return (
    <>
      <div className="breakdown-filters">
        <label>
          Cinema hall
          <Select
            value={room.id}
            onChange={(e) => {
              setHall(e.target.value);
              setDay("");
              setStart(0);
              change("");
            }}
          >
            {data.rooms.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Event
          <Select
            value={movieId}
            onChange={(e) => {
              setMovie(e.target.value);
              setStart(0);
              setDay("");
              change("");
            }}
          >
            <option value="">All events</option>
            {movies.map((id) => (
              <option key={id} value={id}>
                {data.library.find((e) => e.id === id)?.details.title ??
                  filmById(id).title}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Date · IST
          <Select
            value={selectedDay ?? ""}
            disabled={!days.length}
            onChange={(e) => {
              setDay(e.target.value);
              setStart(0);
              change("");
            }}
          >
            {days.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </Select>
        </label>
        <label>
          Showtime · IST
          <Select
            disabled={!active}
            value={active?.start ?? ""}
            onChange={(e) => {
              setStart(Number(e.target.value));
              change("");
            }}
          >
            {shows.map((s) => (
              <option value={s.start} key={s.start}>
                {time(s.start)}
                {!movieId &&
                  " · " +
                    (data.library.find((e) => e.id === s.movieId)?.details
                      .title ?? filmById(s.movieId).title)}
                {s.start < Date.now() ? " (past)" : ""}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Find a booking
          <span className="search-field">
            <Search size={16} />
            <input
              type="search"
              placeholder={
                companyId === "lumen"
                  ? "Seat, name, contact or booking ID"
                  : "Seat or booking ID"
              }
              value={filter}
              onChange={(e) => change(e.target.value)}
            />
          </span>
        </label>
      </div>
      <Notice>{message(error)}</Notice>
      {!active ? (
        <p className="empty">No matching shows in this hall.</p>
      ) : error ? null : rows ? (
        <section className="panel table-panel">
          <div className="table-heading">
            <h3>
              {data.library.find((e) => e.id === active.movieId)?.details
                .title ?? filmById(active.movieId).title}
            </h3>
            <p className="muted">
              {bookingCount} {bookingCount === 1 ? "booking" : "bookings"} ·{" "}
              {rows.length} / {capacity(room)} seats sold ·{" "}
              {money(rows.reduce((n, t) => n + t.price, 0))}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Seat ID</th>
                  <th>Category</th>
                  {companyId === "lumen" && (
                    <>
                      <th>User</th>
                      <th>Contact</th>
                    </>
                  )}
                  <th>Showtime (IST)</th>
                  <th>Booking ID</th>
                  <th>Booked at (IST)</th>
                  <th>Price</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {visible?.map((r) => (
                  <tr key={r.seat}>
                    <td>
                      <b className="seat-code">{r.seat}</b>
                    </td>
                    <td>{r.category ?? "Standard"}</td>
                    {companyId === "lumen" && (
                      <>
                        <td>{r.name}</td>
                        <td>{displayContact(r.email)}</td>
                      </>
                    )}
                    <td>
                      {date(active.start, { day: "numeric", month: "short" })} ·{" "}
                      {time(active.start)}
                    </td>
                    <td>
                      <code>{r.bookingId}</code>
                    </td>
                    <td>
                      {date(r.bookedAt, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      · {time(r.bookedAt)}
                    </td>
                    <td>{money(r.price)}</td>
                    <td>
                      <span className="status">
                        {r.checkedAt ? "Checked in" : "Confirmed"}
                      </span>
                      {!r.checkedAt && active.start > Date.now() && (
                        <div>
                          <CancelBooking
                            companyId={companyId}
                            bookingId={r.bookingId}
                            start={active.start}
                            title={
                              data.library.find((e) => e.id === active.movieId)
                                ?.details.title ??
                              filmById(active.movieId).title
                            }
                            seats={rows
                              .filter((x) => x.bookingId === r.bookingId)
                              .map((x) => x.seat)
                              .sort(bySeat)}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!visible?.length && (
            <p className="empty">
              {filter
                ? "No matching bookings."
                : "No seats booked for this show."}
            </p>
          )}
        </section>
      ) : (
        <Spinner />
      )}
    </>
  );
}
