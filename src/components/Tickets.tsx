import { TicketHelp } from "./Support";
import { Reminder, Review, Waits } from "./Engagement";
import type { Result } from "@/lib/api";
import { TicketStrip } from "./Identity";
import { tint } from "@/lib/brand";
import { Invoice } from "./Invoice";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { QrCode } from "lucide-react";
import { Modal } from "./UI";
import { CancelBooking } from "./CancelBooking";
import { artwork } from "@/lib/events";
import { cost } from "../lib/pricing";
import { Check, Ticket as TicketIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api, message } from "@/lib/api";
import { filmById, type Ticket, date, time, money } from "@/lib/catalog";
import { Notice, Spinner } from "./UI";
function Pass({
  ticket: t,
  unread = false,
}: {
  ticket: Ticket;
  unread?: boolean;
}) {
  const film = t.film ?? filmById(t.movieId);
  const [open, show] = useState(false);
  const status = t.cancelledAt
    ? "Cancelled"
    : t.checkedAt
      ? "Checked in"
      : (t.ends ?? t.start) <= Date.now()
        ? "Past show"
        : "Confirmed";
  return (
    <article
      className={"pass panel ticket-" + (t.terms?.brand?.look ?? "Default")}
      style={t.terms?.brand ? tint(t.terms.brand) : undefined}
    >
      {t.terms?.brand && (
        <TicketStrip name={t.venue?.name ?? "Lumen"} brand={t.terms.brand} />
      )}

      <div className="pass-main">
        <img src={artwork(film)} alt="" />
        <div>
          <span className={status === "Confirmed" ? "status" : "status past"}>
            {status}
          </span>
          <h2>{film.title}</h2>
          {t.venue && (
            <p className="break-words">
              {t.venue.name} · {t.venue.city}
            </p>
          )}
          <p className="mono">
            {date(t.start)} · {time(t.start)} IST
          </p>
          <p className="muted">
            {t.hall.name} · {t.hall.format}
            {t.category && " · " + t.category}
          </p>
        </div>
      </div>
      <div className="stub">
        <div>
          <small>Seats</small>
          <b>
            {t.seats
              .map((id) => id + " · " + money(t.seatPrices[id]))
              .join(", ")}
          </b>
        </div>
        <div>
          <small>{t.cancelledAt ? "Original total" : "Total"}</small>
          <b>{money(cost(t.seatPrices, t.seats))}</b>
        </div>
        <div>
          {t.terms?.promo && (
            <small>
              {t.terms.promo} · Saved {money(t.terms.discount ?? 0)}
            </small>
          )}
          <small>Booking ID</small>
          <code>{t.bookingId}</code>
        </div>
      </div>
      <Reminder ticket={t} />
      <Review ticket={t} />
      <TicketHelp bookingId={t.bookingId} unread={unread} />
      {t.payment && <Invoice ticket={t} payment={t.payment} />}
      {t.cancelledAt ? (
        <p className="pass-options muted">
          Cancelled {date(t.cancelledAt)} · {time(t.cancelledAt)} IST
        </p>
      ) : t.checkedAt ? (
        <p className="pass-options muted">
          Admitted {date(t.checkedAt)} · {time(t.checkedAt)} IST
        </p>
      ) : (
        t.entryCode && (
          <div className="pass-options">
            <button className="primary" onClick={() => show(true)}>
              <QrCode size={18} />
              Show entry pass
            </button>
            {t.terms && t.start > Date.now() && (
              <small className="muted">
                {t.terms.until > Date.now()
                  ? "Cancel before " +
                    date(t.terms.until) +
                    " · " +
                    time(t.terms.until) +
                    " IST"
                  : t.terms.until === 0
                    ? "Final sale"
                    : "Cancellation window closed"}
              </small>
            )}
            {(t.terms?.until ?? t.start) > Date.now() && (
              <CancelBooking
                bookingId={t.bookingId}
                seats={t.seats}
                title={film.title}
                start={t.start}
              />
            )}
            {open && (
              <Modal title="Entry pass" close={() => show(false)}>
                <div className="qr-ticket">
                  {t.terms?.brand && (
                    <TicketStrip
                      name={t.venue?.name ?? "Lumen"}
                      brand={t.terms.brand}
                    />
                  )}
                  <h2>{film.title}</h2>
                  <p>
                    {t.venue?.name} · {t.hall.name}
                  </p>
                  <p className="mono">
                    {date(t.start)} · {time(t.start)} IST
                  </p>
                  <QRCodeSVG
                    value={"LUMEN:" + t.entryCode}
                    size={240}
                    level="M"
                    marginSize={4}
                    title="Group entry QR code"
                  />
                  <b>
                    {t.seats.join(", ")}
                    {t.category && " · " + t.category}
                  </b>
                  <p>
                    One scan admits everyone on this booking. Keep this pass
                    private.
                  </p>
                  <p className="hint">
                    Entry opens one hour before the show. An online staff check
                    is required.
                  </p>
                  <details>
                    <summary>Manual entry code</summary>
                    <code>{t.entryCode}</code>
                  </details>
                </div>
              </Modal>
            )}
          </div>
        )
      )}
    </article>
  );
}
export function Confirmed({
  ticket,
  done,
  tickets,
}: {
  ticket: Ticket;
  done: () => void;
  tickets: () => void;
}) {
  return (
    <main className="wrap page receipt">
      <div className="success">
        <Check size={32} />
      </div>
      <h1>Booking confirmed</h1>
      <p className="muted">
        Open My tickets for your group QR pass and cancellation options.
      </p>
      <Pass ticket={ticket} />
      <div className="flex justify-center gap-3 flex-wrap">
        <button className="secondary" onClick={done}>
          Browse events
        </button>
        <button className="primary" onClick={tickets}>
          <TicketIcon size={18} />
          My tickets
        </button>
      </div>
    </main>
  );
}
export function MyTickets({
  inbox,
  inboxError,
  browse,
  userId,
}: {
  browse: () => void;
  userId: string;
  inbox?: Result["inbox"];
  inboxError: string;
}) {
  const { data, error } = useQuery({
    queryKey: ["tickets", userId],
    queryFn: () => api.tickets.query(),
    refetchInterval: 10000,
    staleTime: 0,
  });
  return (
    <main className="wrap page narrow">
      <div className="eyebrow ticket-kicker">
        <TicketIcon size={16} />
        Your bookings
      </div>
      <h1>My tickets</h1>
      <Notice>{inboxError}</Notice>
      {!!inbox?.updates.length && (
        <p className="ops-unread" role="status">
          New updates on {inbox.updates.length}{" "}
          {inbox.updates.length === 1 ? "booking" : "bookings"}. Open Updates &
          help on the marked tickets.
        </p>
      )}
      {inbox && <Waits inbox={inbox} />}
      {!!inbox?.soon && (
        <p className="hint">
          {inbox.soon} {inbox.soon === 1 ? "show starts" : "shows start"} in the
          next 24 hours.
        </p>
      )}
      <Notice>{message(error)}</Notice>
      {!data && !error && <Spinner />}
      {!data?.length && data && (
        <div className="empty panel ticket-empty">
          <TicketIcon size={42} className="mx-auto mb-4 accent" />

          <p>Your tickets will appear here after you book.</p>
          <button className="primary mt-5" onClick={browse}>
            Browse events
          </button>
        </div>
      )}
      {!error &&
        data
          ?.slice()
          .sort((a, b) => {
            const soon = (t: Ticket) =>
              !t.cancelledAt && !t.checkedAt && t.start > Date.now()
                ? t.start
                : Infinity;
            return soon(a) - soon(b) || b.bookedAt - a.bookedAt;
          })
          .map((t) => (
            <Pass
              key={t.bookingId}
              ticket={t}
              unread={inbox?.updates.includes(t.bookingId)}
            />
          ))}
    </main>
  );
}
