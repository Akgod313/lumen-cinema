import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarPlus, Star, X } from "lucide-react";
import { api, message, type Result, type Screening } from "@/lib/api";
import { calendar, topics } from "@/lib/engagement";
import { venuePath } from "@/lib/brand";
import { showId, date, time, type Ticket } from "@/lib/catalog";
import { Notice, Modal, Select } from "./UI";

type Inbox = Result["inbox"];
export function WaitButton({
  show,
  user,
  signIn,
  inbox,
  held,
}: {
  show: Screening;
  user: boolean;
  signIn: () => void;
  inbox?: Inbox;
  held: boolean;
}) {
  const client = useQueryClient();
  const joined = inbox?.waiting.some(
    (w) => showId(w.hallId, w.start) === show.id,
  );
  const mutation = useMutation({
    mutationFn: async () => {
      const key = {
        hallId: show.hall.id,
        start: show.start,
        performanceId: show.performanceId,
      };
      if (joined) await api.waitLeave.mutate(key);
      else await api.waitJoin.mutate(key);
    },
    onSettled: async () => {
      await Promise.all(
        ["inbox", "program"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <div className="wait-option">
      <button
        className="slot"
        aria-pressed={!!joined}
        disabled={mutation.isPending}
        onClick={() => (user ? mutation.mutate() : signIn())}
      >
        <span>{time(show.start)}</span>
        <small>{held ? "On hold" : "Sold out"}</small>
        <small>
          {mutation.isPending
            ? "Updating…"
            : joined
              ? "Leave waitlist"
              : user
                ? "Join waitlist"
                : "Sign in to join"}
        </small>
      </button>
      <Notice>{message(mutation.error)}</Notice>
    </div>
  );
}
export function Waits({ inbox }: { inbox: Inbox }) {
  const client = useQueryClient();
  const leave = useMutation({
    mutationFn: (key: { start: number; hallId: string }) =>
      api.waitLeave.mutate(key),
    onSuccess: () => client.invalidateQueries({ queryKey: ["inbox"] }),
  });
  if (!inbox.waiting.length) return null;
  return (
    <section className="wait-card panel">
      <h2>
        <Bell size={18} />
        Your waitlist
      </h2>
      <p className="muted">
        Availability updates here. Seats are open to everyone until held.
      </p>
      {inbox.waiting.map((w) => {
        const link = venuePath(w.companyId, w.slug),
          id = showId(w.hallId, w.start);
        return (
          <div className="wait-entry" key={id}>
            <div>
              <b>{w.title}</b>
              <p>
                {w.venue} · {w.hall}
              </p>
              <p>
                {date(w.start)} · {time(w.start)} IST
              </p>
            </div>
            {w.free > 0 ? (
              <a
                className="primary"
                href={
                  link +
                  (link.includes("?") ? "&" : "?") +
                  "show=" +
                  encodeURIComponent(id)
                }
              >
                {w.free} available · Choose seats
              </a>
            ) : (
              <span className="muted">Waiting</span>
            )}
            <button
              className="icon-btn"
              aria-label={"Leave waitlist for " + w.title}
              disabled={leave.isPending}
              onClick={() => leave.mutate({ hallId: w.hallId, start: w.start })}
            >
              <X size={18} />
            </button>
          </div>
        );
      })}
      <Notice>{message(leave.error)}</Notice>
    </section>
  );
}
export function Reminder({ ticket: t }: { ticket: Ticket }) {
  if (t.cancelledAt || t.checkedAt || !t.ends || t.start <= Date.now())
    return null;
  const soon = t.start - Date.now() <= 86400000;
  return (
    <div className="pass-options reminder">
      <span>
        {soon
          ? "Coming up · " + date(t.start) + " at " + time(t.start) + " IST"
          : "Add a one-hour reminder to your calendar"}
      </span>
      <button
        className="link"
        onClick={() => {
          const file = calendar(t);
          if (!file) return;
          const url = URL.createObjectURL(
            new Blob([file], { type: "text/calendar;charset=utf-8" }),
          );
          const a = document.createElement("a");
          a.href = url;
          a.download = "lumen-show.ics";
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        <CalendarPlus size={16} />
        Add to calendar
      </button>
    </div>
  );
}
export function Review({ ticket: t }: { ticket: Ticket }) {
  const [open, show] = useState(false),
    [rating, score] = useState(t.rating ?? 0),
    [topic, choose] = useState<(typeof topics)[number]>(
      (t.feedback as (typeof topics)[number]) ?? "Show",
    );
  const client = useQueryClient();
  const post = useMutation({
    mutationFn: () =>
      api.rate.mutate({ bookingId: t.bookingId, rating, topic }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["tickets"] });
      show(false);
    },
  });
  if (!t.checkedAt || !t.ends || t.ends > Date.now()) return null;
  return (
    <div className="pass-options">
      <span>
        {t.rating
          ? "Your rating · " + t.rating + "/5 · " + t.feedback
          : "How was your visit?"}
      </span>
      <button className="link" onClick={() => show(true)}>
        {t.rating ? "Edit rating" : "Rate your visit"}
      </button>
      {open && (
        <Modal title="Rate your visit" close={() => show(false)}>
          <div className="form">
            <h2>Rate your visit</h2>
            <p>
              {t.venue?.name} · {t.hall.name}
            </p>
            <div className="review-stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  aria-label={n + " out of 5"}
                  aria-pressed={rating === n}
                  onClick={() => score(n)}
                >
                  <Star fill={rating >= n ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
            <label>
              What influenced your rating most?
              <Select
                value={topic}
                onChange={(e) => choose(e.target.value as typeof topic)}
              >
                {topics.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </Select>
            </label>
            <p className="muted">
              The venue sees combined ratings and topic counts.
            </p>
            <Notice>{message(post.error)}</Notice>
            <button
              className="primary"
              disabled={!rating || post.isPending}
              onClick={() => post.mutate()}
            >
              Save rating
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
