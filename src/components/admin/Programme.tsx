import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Plus, Trash2, X, CalendarDays } from "lucide-react";
import { api, message } from "@/lib/api";
import { date, money, time, type Show } from "@/lib/catalog";
import { showClock } from "@/lib/pricing";
import {
  artwork,
  asFilm,
  kinds,
  themes,
  type Listing,
  type Tier,
} from "@/lib/events";
import { Modal, Notice, Select } from "../UI";
import type { OverviewData } from "./metrics";

type Entry = OverviewData["library"][number];
type Editor =
  | { mode: "new" | "edit" | "copy"; entry?: Entry }
  | { mode: "schedule"; entry: Entry; repeat?: Show }
  | { mode: "delete"; id: string; title: string }
  | { mode: "remove"; id: string; title: string };
const blank: Listing = {
  title: "",
  kind: "Movie",
  genre: "",
  artist: "",
  language: "English",
  minutes: 120,
  description: "",
  theme: "Jade",
};
const label = (s: Show) =>
  date(s.start, { day: "numeric", month: "short", year: "numeric" }) +
  " · " +
  time(s.start);

export function Programme({
  companyId,
  data,
  published,
}: {
  companyId: string;
  data: OverviewData;
  published: boolean;
}) {
  const client = useQueryClient();
  const [editor, open] = useState<Editor | null>(null);
  const [filter, choose] = useState("");
  const [status, announce] = useState("");
  const shows = data.upcoming.filter(
    (s) => s.performanceId && (!filter || filter === s.hall.id),
  );
  const action = useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => {
      await fn();
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["overview", companyId] });
      announce(
        editor?.mode === "schedule"
          ? published
            ? "Show added to your booking page."
            : "Show added. Your booking page is private."
          : editor?.mode === "remove"
            ? "Show removed."
            : editor?.mode === "delete"
              ? "Event deleted."
              : "Event saved. Choose Schedule to add a show.",
      );
      open(null);
    },
  });
  function launch(value: Editor | null) {
    if (!action.isPending) {
      action.reset();
      announce("");
      open(value);
    }
  }
  const pending = action.isPending,
    notice = <Notice>{message(action.error)}</Notice>;
  return (
    <section className="event-desk">
      <div className="section-head">
        <h1>Events</h1>
        <button className="primary" onClick={() => launch({ mode: "new" })}>
          <Plus size={17} />
          Add event
        </button>
      </div>
      {status && (
        <p role="status" className="accent">
          {status}
        </p>
      )}
      <div className="panel programme-panel">
        <h2>Event library</h2>
        <p className="muted">
          {data.library.length
            ? "Schedule an event in multiple halls or on different dates. Duplicate a scheduled event to change its details."
            : "Start with a movie, a live performance or a workshop. Customers see an event only once it has an upcoming show."}
        </p>
        {!data.rooms.length && (
          <p className="hint">
            Add a hall under Cinema halls before scheduling.
          </p>
        )}
        {data.library.map((entry) => {
          const { id, details } = entry,
            locked = data.scheduledIds.includes(id),
            film = asFilm(id, details);
          return (
            <article key={id} className="event-row">
              <img alt="" src={artwork(film)} />
              <div className="event-name">
                <span className="eyebrow">{details.kind}</span>
                <h3>{details.title}</h3>
                <p className="hint">
                  {details.language} · {film.duration} ·{" "}
                  {locked ? "Scheduled" : "Draft"}
                </p>
              </div>
              <div className="biz-actions">
                {!locked && (
                  <button
                    className="link"
                    onClick={() => launch({ mode: "edit", entry })}
                  >
                    Edit
                  </button>
                )}
                <button
                  className="link"
                  onClick={() => launch({ mode: "copy", entry })}
                >
                  Duplicate
                </button>
                {!locked && (
                  <button
                    className="icon-btn"
                    aria-label={"Delete " + details.title}
                    onClick={() =>
                      launch({ mode: "delete", id, title: details.title })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <button
                  className="secondary"
                  disabled={!data.rooms.length}
                  onClick={() => launch({ mode: "schedule", entry })}
                >
                  <CalendarPlus size={16} />
                  Schedule
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <div className="panel programme-panel">
        <div className="section-head">
          <h2>Upcoming shows</h2>
          <Select
            aria-label="Filter by hall"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All halls</option>
            {data.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </div>
        {companyId === "lumen" && (
          <p className="hint">
            This list shows your custom schedule. Overview also includes demo
            screenings.
          </p>
        )}
        {!shows.length && (
          <p className="muted">No upcoming events scheduled here.</p>
        )}
        {shows.map((s) => {
          const sold =
            data.results.find(
              (a) => a.hallId === s.hall.id && a.start === s.start,
            )?.count ?? 0;
          const entry = data.library.find((e) => e.id === s.movieId);
          return (
            <article key={s.performanceId} className="event-row">
              <CalendarDays size={24} />
              <div className="event-name">
                <span className="accent mono">{label(s)} IST</span>
                <h3>
                  {s.film?.title} · {s.hall.name}
                </h3>
                <p className="hint">
                  {s.tiers
                    ?.map(
                      (t) =>
                        t.name +
                        " " +
                        (t.price ? money(t.price) : "at seat rates"),
                    )
                    .join(" · ")}
                </p>
              </div>
              <div className="biz-actions">
                {entry && (
                  <button
                    className="link"
                    onClick={() =>
                      launch({ mode: "schedule", entry, repeat: s })
                    }
                  >
                    Repeat
                  </button>
                )}
                {sold ? (
                  <span className="hint">
                    {sold} {sold === 1 ? "seat" : "seats"} sold · Locked
                  </span>
                ) : (
                  <button
                    className="secondary"
                    onClick={() =>
                      launch({
                        mode: "remove",
                        id: s.performanceId!,
                        title: s.film?.title + " · " + label(s),
                      })
                    }
                  >
                    Remove
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {editor && (
        <Modal
          wide={editor.mode !== "delete" && editor.mode !== "remove"}
          title={
            editor.mode === "schedule"
              ? "Schedule show"
              : editor.mode === "new"
                ? "Add event"
                : "Manage event"
          }
          close={() => launch(null)}
        >
          {editor.mode === "schedule" ? (
            <ScheduleForm
              data={data}
              companyId={companyId}
              editor={editor}
              published={published}
              pending={pending}
              submit={(input) =>
                action.mutate(() => api.admin.scheduleEvent.mutate(input))
              }
            />
          ) : editor.mode === "remove" || editor.mode === "delete" ? (
            <>
              <h2>
                {editor.mode === "remove" ? "Remove show?" : "Delete event?"}
              </h2>
              <div className="form">
                <p>{editor.title}</p>
                {companyId === "lumen" && editor.mode === "remove" && (
                  <p className="hint">
                    Removing the hall’s last custom show restores the demo
                    schedule.
                  </p>
                )}
                <button
                  className="danger"
                  disabled={pending}
                  onClick={() =>
                    action.mutate(() =>
                      editor.mode === "remove"
                        ? api.admin.unschedule.mutate({
                            companyId,
                            id: editor.id,
                          })
                        : api.admin.discardEvent.mutate({
                            companyId,
                            id: editor.id,
                          }),
                    )
                  }
                >
                  Confirm {editor.mode === "remove" ? "removal" : "deletion"}
                </button>
              </div>
            </>
          ) : (
            <EventForm
              initial={editor.entry?.details ?? blank}
              editing={editor.mode === "edit"}
              pending={pending}
              submit={(details) =>
                action.mutate(() =>
                  api.admin.saveEvent.mutate({
                    companyId,
                    details,
                    ...(editor.mode === "edit"
                      ? {
                          id: editor.entry?.id,
                          revision: editor.entry?.revision,
                        }
                      : {}),
                  }),
                )
              }
            />
          )}
          {notice}
        </Modal>
      )}
    </section>
  );
}

function EventForm({
  initial,
  editing,
  pending,
  submit,
}: {
  initial: Listing;
  editing: boolean;
  pending: boolean;
  submit: (v: Listing) => void;
}) {
  const [value, set] = useState(initial);
  function patch(changes: Partial<Listing>) {
    set({ ...value, ...changes });
  }
  return (
    <>
      <h2>{editing ? "Edit event" : "Add event"}</h2>
      <form
        className="form programme-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(value);
        }}
      >
        <label>
          Title
          <input
            required
            minLength={2}
            maxLength={90}
            value={value.title}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="Movie or event name"
          />
        </label>
        <div className="event-pair">
          <label>
            Event type
            <Select
              value={value.kind}
              onChange={(e) =>
                patch({ kind: e.target.value as Listing["kind"] })
              }
            >
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </Select>
          </label>
          <label>
            Duration in minutes
            <input
              type="number"
              min={5}
              max={720}
              required
              value={value.minutes || ""}
              onChange={(e) => patch({ minutes: Number(e.target.value) })}
            />
          </label>
        </div>
        <div className="event-pair">
          <label>
            Language
            <input
              required
              maxLength={32}
              value={value.language}
              onChange={(e) => patch({ language: e.target.value })}
            />
          </label>
          <label>
            Genre
            <input
              placeholder="Optional"
              maxLength={32}
              value={value.genre}
              onChange={(e) => patch({ genre: e.target.value })}
            />
          </label>
        </div>
        <label>
          Cast or performers
          <input
            maxLength={90}
            placeholder="Optional"
            value={value.artist}
            onChange={(e) => patch({ artist: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            rows={3}
            maxLength={600}
            placeholder="What can guests expect?"
            value={value.description}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </label>
        <fieldset>
          <legend>Poster style</legend>
          <div className="event-palettes">
            {themes.map((theme) => (
              <button
                type="button"
                key={theme}
                aria-pressed={theme === value.theme}
                onClick={() => patch({ theme })}
              >
                <img
                  src={artwork(asFilm("", { ...value, theme }), true)}
                  alt=""
                />
                {theme}
              </button>
            ))}
          </div>
        </fieldset>
        <button className="primary" disabled={pending}>
          {pending ? "Saving…" : "Save event"}
        </button>
      </form>
    </>
  );
}

function ScheduleForm({
  data,
  companyId,
  editor,
  pending,
  published,
  submit,
}: {
  data: OverviewData;
  companyId: string;
  editor: Extract<Editor, { mode: "schedule" }>;
  pending: boolean;
  published: boolean;
  submit: (v: Parameters<typeof api.admin.scheduleEvent.mutate>[0]) => void;
}) {
  const { entry, repeat } = editor;
  const [hallId, setHall] = useState(repeat?.hall.id ?? data.rooms[0]?.id);
  const [tiers, change] = useState<Tier[]>(
    repeat?.tiers ?? [{ name: "Standard", price: null }],
  );
  const [startDate, setDate] = useState(
    showClock((repeat?.start ?? Date.now()) + 86400000).date,
  );
  const [clock, setTime] = useState(
    repeat ? showClock(repeat.start).time : "18:00",
  );
  const start = Date.parse(startDate + "T" + clock + ":00+05:30");
  const ends = start + entry.details.minutes * 60000;
  const overlaps = data.upcoming.find(
    (s) =>
      s.hall.id === hallId &&
      s.start < ends &&
      s.start +
        (data.library.find((e) => e.id === s.movieId)?.details.minutes ?? 180) *
          60000 >
        start &&
      (s.performanceId ||
        data.results.some((r) => r.hallId === hallId && r.start === s.start)),
  );
  function patch(i: number, value: Partial<Tier>) {
    change(tiers.map((t, n) => (n === i ? { ...t, ...value } : t)));
  }
  return (
    <>
      <h2>Schedule show</h2>
      <p className="muted">
        {entry.details.title} · {entry.details.minutes} min
      </p>
      <form
        className="form programme-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit({
            companyId,
            hallId,
            eventId: entry.id,
            revision: entry.revision,
            start,
            tiers,
          });
        }}
      >
        <label>
          Hall
          <Select
            required
            value={hallId}
            onChange={(e) => setHall(e.target.value)}
          >
            {data.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </label>
        <div className="event-pair">
          <label>
            Show date
            <input
              required
              type="date"
              min={showClock(Date.now()).date}
              max={showClock(Date.now() + 366 * 86400000).date}
              value={startDate}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Start time (IST)
            <input
              required
              type="time"
              value={clock}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        </div>
        {Number.isFinite(ends) && (
          <p className="hint">
            Ends {date(ends)} · {time(ends)} IST
          </p>
        )}
        {companyId === "lumen" && !data.manualHalls.includes(hallId) && (
          <p className="muted">
            This replaces unsold demo shows in this hall. Booked demo shows stay
            on the schedule with three hours reserved per show.
          </p>
        )}
        <h3>Ticket categories</h3>
        <p className="hint">
          Leave the price blank to use hall and seat rates. A flat price applies
          to every seat. Customers choose one category per booking. Staff must
          check eligibility for discounted tickets.
        </p>
        {tiers.map((t, i) => (
          <div key={i} className="tier-fields">
            <label>
              Category {i + 1}
              <input
                required
                maxLength={32}
                value={t.name}
                onChange={(e) => patch(i, { name: e.target.value })}
              />
            </label>
            <label>
              Flat price (₹)
              <input
                min={50}
                max={5000}
                type="number"
                placeholder="Seat rates"
                value={t.price ?? ""}
                onChange={(e) =>
                  patch(i, {
                    price: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </label>
            <button
              disabled={tiers.length === 1}
              className="icon-btn"
              aria-label={"Remove category " + (i + 1)}
              type="button"
              onClick={() => change(tiers.filter((_, n) => n !== i))}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {tiers.length < 8 && (
          <button
            type="button"
            className="link"
            onClick={() => change([...tiers, { name: "", price: null }])}
          >
            + Add category
          </button>
        )}
        <Notice>
          {overlaps
            ? "Overlaps the " + time(overlaps.start) + " show in this hall."
            : start <= Date.now()
              ? "Choose a future showtime."
              : ""}
        </Notice>
        <p className="hint">
          {published
            ? "This show will be available for booking immediately."
            : "The show stays private until the owner opens bookings."}
        </p>
        <button
          className="primary"
          disabled={
            pending ||
            !!overlaps ||
            !Number.isFinite(start) ||
            start <= Date.now()
          }
        >
          {pending ? "Scheduling…" : "Schedule show"}
        </button>
      </form>
    </>
  );
}
