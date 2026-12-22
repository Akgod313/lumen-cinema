import { useState } from "react";
import {
  ArrowRight,
  Check,
  Clock3,
  MessagesSquare,
  RefreshCw,
  ScanLine,
  Ticket,
  XCircle,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api, message } from "@/lib/api";
import { date, time } from "@/lib/catalog";
import { actions, caseLabel } from "@/lib/operations";
import { Notice, Spinner, Select } from "../UI";
import { Conversation } from "../Support";
import type { Workspace } from "./Workspace";
import type { OverviewData } from "./metrics";

export function LaunchGuide({
  workspace: w,
  data,
  go,
}: {
  workspace: Workspace;
  data: OverviewData;
  go: (tab: "Cinema halls" | "Events" | "Branding") => void;
}) {
  const steps = [
    {
      label: "Add your first hall",
      done: data.rooms.length > 0,
      tab: "Cinema halls",
    },
    {
      label: "Add a title to Events",
      done: data.library.length > 0,
      tab: "Events",
    },
    {
      label: "Schedule a show and set prices",
      done: data.upcoming.length > 0,
      tab: "Events",
    },
    { label: "Open bookings above", done: w.published, tab: null },
  ] as const;
  const total = steps.filter((s) => s.done).length;
  if (w.id === "lumen" || total === steps.length) return null;
  return (
    <section className="panel identity-section ops-guide">
      <div className="ops-line">
        <h2>Get ready for your first booking</h2>
        <b>{total} / 4</b>
      </div>
      <progress aria-label="Venue setup" value={total} max={4} />
      <ol>
        {steps.map(({ label, done, tab }, i) => (
          <li key={label}>
            <span className={done ? "ops-done" : ""}>
              {done ? <Check size={18} aria-label="Complete" /> : i + 1}
            </span>
            {tab && !done ? (
              <button className="link ops-link" onClick={() => go(tab)}>
                {label}
                <ArrowRight size={15} />
              </button>
            ) : (
              label
            )}
          </li>
        ))}
      </ol>
      {w.role === "owner" ? (
        <p>
          Review your{" "}
          <button className="link" onClick={() => go("Branding")}>
            branding and cancellation policy
          </button>{" "}
          before sharing your link.
        </p>
      ) : (
        <p>Only the owner can open bookings and share the public link.</p>
      )}
    </section>
  );
}

export function Operations({ workspace: w }: { workspace: Workspace }) {
  const companyId = w.id;
  const [filter, choose] = useState("Needs reply"),
    [term, search] = useState(""),
    [ticket, open] = useState(""),
    [audit, history] = useState(false);
  const { data, error, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["desk", companyId],
    queryFn: () => api.admin.desk.query({ companyId }),
    refetchInterval: 30000,
  });
  if (error)
    return (
      <section className="panel identity-section">
        <Notice>{message(error)}</Notice>
        <button className="secondary" onClick={() => refetch()}>
          Retry live report
        </button>
      </section>
    );
  if (!data) return <Spinner />;
  const waiting = data.cases.filter((c) => c.kind === "request"),
    overdue = waiting.filter((c) => Date.now() - c.at >= 86400000);
  const rows = data.cases.filter(
    (c) =>
      (filter === "All" || caseLabel(c.kind) === filter) &&
      c.bookingId.toLowerCase().includes(term.trim().toLowerCase()),
  );
  if (filter === "Needs reply") rows.reverse();
  const cards = [
    { icon: MessagesSquare, label: "Awaiting reply", n: waiting.length },
    { icon: Ticket, label: "Bookings · 24h", n: data.counts.confirmed },
    { icon: ScanLine, label: "Check-ins · 24h", n: data.counts.admitted },
    { icon: XCircle, label: "Cancelled · 24h", n: data.counts.cancelled },
  ];
  return (
    <>
      <div className="ops-line mb-5">
        <span className="muted ops-link">
          <Clock3 size={16} />
          Last checked {time(dataUpdatedAt)} IST · Updates every 30s
        </span>
        <button
          className="link ops-link"
          disabled={isFetching}
          onClick={() => refetch()}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      <section className="stats">
        {cards.map((c) => (
          <article className="panel" key={c.label}>
            <span>
              <c.icon size={17} />
              {c.label}
            </span>
            <strong>{c.n ?? 0}</strong>
          </article>
        ))}
      </section>
      {overdue.length > 0 && (
        <p role="status" className="ops-unread">
          {overdue.length}{" "}
          {overdue.length === 1 ? "request has" : "requests have"} been waiting
          at least 24 hours.{" "}
          <button
            className="link"
            onClick={() => {
              history(false);
              choose("Needs reply");
              search("");
            }}
          >
            Show oldest first
          </button>
        </p>
      )}
      {w.role === "owner" && (
        <div className="ops-switch">
          <button aria-pressed={!audit} onClick={() => history(false)}>
            Customer support
          </button>
          <button aria-pressed={audit} onClick={() => history(true)}>
            Activity log
          </button>
        </div>
      )}
      {audit && w.role === "owner" ? (
        <Journal companyId={companyId} />
      ) : (
        <section className="panel identity-section">
          <div className="ops-line">
            <h2>Booking requests</h2>
            <div className="ops-line">
              <input
                type="search"
                aria-label="Find booking ID"
                placeholder="Find booking ID"
                value={term}
                onChange={(e) => search(e.target.value)}
              />
              <Select
                aria-label="Request status"
                value={filter}
                onChange={(e) => choose(e.target.value)}
              >
                {["Needs reply", "Answered", "Resolved", "All"].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </Select>
            </div>
          </div>
          {!rows.length ? (
            <p>
              {filter === "Needs reply" && !term
                ? "No requests waiting for a reply. Customers can contact you from My tickets."
                : "No requests match this filter."}
            </p>
          ) : (
            <ul className="ops-list">
              {rows.map((c) => (
                <li key={c.id}>
                  <div>
                    <b>
                      {c.topic} · {c.bookingId}
                    </b>
                    <small>
                      Show on {date(c.start)} · {time(c.start)} IST
                    </small>
                  </div>
                  <div>
                    <b>{caseLabel(c.kind)}</b>
                    <small>
                      {date(c.at)} · {time(c.at)} IST
                    </small>
                  </div>
                  <button
                    className="link ops-link"
                    onClick={() => open(c.bookingId)}
                  >
                    {c.kind === "request" ? "Reply" : "View thread"}
                    <ArrowRight size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {ticket && (
            <Conversation
              key={ticket}
              companyId={companyId}
              bookingId={ticket}
              close={() => open("")}
            />
          )}
        </section>
      )}
    </>
  );
}
function Journal({ companyId }: { companyId: string }) {
  const [pages, set] = useState<number[]>([]),
    before = pages.at(-1);
  const { data, error } = useQuery({
    queryKey: ["audit", companyId, before],
    queryFn: () => api.admin.audit.query({ companyId, before }),
    refetchInterval: before ? false : 30000,
  });
  return (
    <section className="identity-section panel">
      <h2>Activity log</h2>
      <p>
        Owner access only. The log begins when activity tracking was enabled.
        Times are in IST.
      </p>
      <Notice>{message(error)}</Notice>
      {!error &&
        (!data ? (
          <Spinner />
        ) : !data.length ? (
          <p>No activity recorded yet.</p>
        ) : (
          <>
            <ul className="ops-list">
              {data.slice(0, 50).map((a) => (
                <li key={a.id}>
                  <div>
                    <b>{actions[a.kind] ?? a.kind}</b>
                    {a.bookingId && <small>Booking {a.bookingId}</small>}
                  </div>
                  <span>{a.staff ?? ""}</span>
                  <small>
                    {date(a.at)} · {time(a.at)}
                  </small>
                </li>
              ))}
            </ul>
            <div className="ops-line">
              <button
                className="secondary"
                disabled={!pages.length}
                onClick={() => set(pages.slice(0, -1))}
              >
                Newer
              </button>
              <button
                className="secondary"
                disabled={data.length <= 50}
                onClick={() => set([...pages, data[49].id])}
              >
                Older
              </button>
            </div>
          </>
        ))}
    </section>
  );
}
