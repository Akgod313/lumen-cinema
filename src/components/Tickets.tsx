import { artwork } from "@/lib/events";
import { cost } from "../lib/pricing";
import { Check, Ticket as TicketIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api, message } from "@/lib/api";
import { filmById, type Ticket, date, time, money } from "@/lib/catalog";
import { Notice, Spinner } from "./UI";
function Pass({ ticket: t }: { ticket: Ticket }) {
  const film = t.film ?? filmById(t.movieId);
  return (
    <article className="pass panel">
      <div className="pass-main">
        <img src={artwork(film)} alt="" />
        <div>
          <span className={t.start > Date.now() ? "status" : "status past"}>
            {t.start > Date.now() ? "Confirmed" : "Past show"}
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
          <small>Total</small>
          <b>{money(cost(t.seatPrices, t.seats))}</b>
        </div>
        <div>
          <small>Booking ID</small>
          <code>{t.bookingId}</code>
        </div>
      </div>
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
      <p className="muted">You’ll find this pass in My tickets.</p>
      <Pass ticket={ticket} />
      <div className="flex justify-center gap-3 flex-wrap">
        <button className="secondary" onClick={done}>
          Browse movies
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
  browse,
  userId,
}: {
  browse: () => void;
  userId: string;
}) {
  const { data, error } = useQuery({
    queryKey: ["tickets", userId],
    queryFn: () => api.tickets.query(),
  });
  return (
    <main className="wrap page narrow">
      <h1>My tickets</h1>
      <Notice>{message(error)}</Notice>
      {!data && !error && <Spinner />}
      {!data?.length && data && (
        <div className="empty panel">
          <TicketIcon size={42} className="mx-auto mb-4 accent" />

          <p>Your tickets will appear here after you book.</p>
          <button className="primary mt-5" onClick={browse}>
            Browse movies
          </button>
        </div>
      )}
      {!error && data?.map((t) => <Pass key={t.bookingId} ticket={t} />)}
    </main>
  );
}
