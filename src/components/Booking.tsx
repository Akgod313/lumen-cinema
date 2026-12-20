import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Eye, Ticket as TicketIcon, X } from "lucide-react";
import { api, errorCode, message, type Screening } from "@/lib/api";
import {
  time,
  date,
  money,
  filmById,
  bySeat,
  type Ticket,
} from "@/lib/catalog";
import type { PublicUser } from "@/server/schema";
import { Theatre } from "./theatre/Theatre";
import { Notice, Spinner } from "./UI";
type Props = {
  show: Screening;
  user: PublicUser | null;
  back: () => void;
  success: (t: Ticket) => void;
  initialSeats?: string[];
  signIn: (seats: string[]) => void;
};
export default function Booking({
  show,
  user,
  back,
  success,
  signIn,
  initialSeats,
}: Props) {
  const [selected, setSeats] = useState<string[]>(initialSeats ?? []),
    [preview, focus] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const client = useQueryClient();
  const { hall, start } = show,
    film = filmById(show.movieId),
    key = { hallId: hall.id, start };
  const {
    data: taken,
    error,
    refetch,
  } = useQuery({
    queryKey: ["seats", show.id],
    queryFn: () => api.seats.query(key),
    refetchInterval: (query) =>
      errorCode(query.state.error) === "NOT_FOUND" ? false : 2500,
    staleTime: 0,
    retry: false,
  });
  const book = useMutation({
    mutationFn: () => api.book.mutate({ ...key, seats: selected }),
    onSuccess: (ticket) => {
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("lumen-seats");
        channel.postMessage(show.id);
        channel.close();
      }
      success(ticket);
    },
    onError: (cause) => {
      if (errorCode(cause) === "UNAUTHORIZED") {
        void client.invalidateQueries({ queryKey: ["session"] });
        signIn(selected);
      }
      void refetch();
    },
  });
  useEffect(() => {
    if (errorCode(error) === "NOT_FOUND")
      void client.invalidateQueries({ queryKey: ["program"] });
  }, [client, error]);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("lumen-seats");
    channel.onmessage = (e) => {
      if (e.data === show.id) void refetch();
    };
    return () => channel.close();
  }, [show.id, refetch]);
  useEffect(() => {
    if (!taken || !selected.some((s) => taken.includes(s)) || book.isPending)
      return;
    const lost = selected.filter((s) => taken.includes(s));
    setNote(
      `${lost.join(", ")} just sold. ` +
        (lost.length === selected.length
          ? "Choose other seats to continue."
          : "Your remaining seats are still selected."),
    );
    if (preview && lost.includes(preview)) focus(null);
    setSeats((prev) => prev.filter((s) => !lost.includes(s)));
  }, [taken, selected, preview, book.isPending]);
  function toggle(seat: string, openPreview = false) {
    if (book.isPending || error || !taken || taken.includes(seat)) return;
    setNote("");
    book.reset();
    if (selected.includes(seat)) {
      setSeats(selected.filter((s) => s !== seat));
      if (preview === seat) focus(null);
    } else if (selected.length === 10)
      setNote("Up to 10 seats can be booked together.");
    else {
      setSeats([...selected, seat].sort(bySeat));
      if (openPreview) focus(seat);
    }
  }
  return (
    <main className="wrap booking-page page">
      <button className="back" onClick={back} disabled={book.isPending}>
        <ChevronLeft />
        Showtimes
      </button>
      <div className="booking-title">
        <div>
          <h1>Choose your seats</h1>
          <p className="muted">
            {hall.name} · {hall.format}{" "}
            <span className="mono">
              {date(start)} · {time(start)} IST
            </span>
          </p>
        </div>
      </div>
      <div className="booking-layout">
        {error ? (
          <section className="panel empty">
            <Notice>{message(error)}</Notice>
            {errorCode(error) === "NOT_FOUND" ? (
              <button className="secondary" onClick={back}>
                Choose another show
              </button>
            ) : (
              <button className="secondary" onClick={() => void refetch()}>
                Retry availability
              </button>
            )}
          </section>
        ) : taken ? (
          <Theatre
            hall={hall}
            movieId={film.id}
            taken={taken}
            selected={selected}
            preview={preview}
            toggle={toggle}
            focus={focus}
          />
        ) : (
          <Spinner />
        )}
        <aside className="summary panel">
          <h2>Your booking</h2>
          <div className="summary-film">
            <img src={`/art/${film.id}.webp`} alt="" />
            <div>
              <h3>{film.title}</h3>
              <p className="muted">English · {film.duration}</p>
              <small>
                {hall.format} · {film.certificate}
              </small>
            </div>
          </div>
          <div className="row-label">
            <b>Selected seats</b>
            <span>{selected.length} / 10</span>
          </div>
          {selected.length === 0 ? (
            <p className="choose-copy">
              Select a seat to see the screen from that spot.
            </p>
          ) : (
            <div className="chosen">
              {selected.map((s) => (
                <div key={s} className={preview === s ? "focused" : ""}>
                  <b>{s}</b>
                  <button
                    className="peek"
                    aria-label={
                      preview === s
                        ? "Overview"
                        : "Preview seat " + s + " in 3D"
                    }
                    onClick={() => focus(preview === s ? null : s)}
                  >
                    <Eye size={16} />
                    {preview === s ? "Overview" : "View in 3D"}
                  </button>
                  <button
                    className="remove"
                    disabled={book.isPending}
                    aria-label={"Deselect " + s}
                    onClick={() => toggle(s)}
                  >
                    <X size={17} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="totals">
            <div className="row-label muted">
              <span>
                {selected.length} × {money(hall.price)}
              </span>
              <span>{money(hall.price * selected.length)}</span>
            </div>
            <div className="row-label">
              <b>Total</b>
              <strong>{money(hall.price * selected.length)}</strong>
            </div>
            <Notice>{note || message(book.error)}</Notice>
            <button
              className="primary"
              onClick={() => (user ? book.mutate() : signIn(selected))}
              disabled={!taken || !selected.length || !!error || book.isPending}
            >
              <TicketIcon size={19} />
              {book.isPending
                ? "Booking…"
                : !user
                  ? "Sign in to book"
                  : "Confirm booking"}
            </button>
            <small>Demo booking · No payment required</small>
          </div>
        </aside>
      </div>
    </main>
  );
}
