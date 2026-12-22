import { memberCode, giftLabel } from "@/lib/engagement";
import { afterDiscount, deadline, policy } from "@/lib/brand";
import type { Program } from "@/lib/api";
import { artwork, categoryPrices } from "@/lib/events";
import { Select } from "./UI";
import { cost, priceList, priceRange, type Prices } from "../lib/pricing";
import { useEffect, useState, useMemo, useRef } from "react";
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
  company: Program["company"];
  user: PublicUser | null;
  back: () => void;
  success: (t: Ticket) => void;
  initialSeats?: string[];
  initialCategory?: string;
  signIn: (seats: string[], category?: string) => void;
};
export default function Booking({
  show,
  company,
  user,
  back,
  success,
  signIn,
  initialSeats,
  initialCategory,
}: Props) {
  const [selected, setSeats] = useState<string[]>(initialSeats ?? []),
    [preview, focus] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const client = useQueryClient();
  const { hall, start } = show,
    film = show.film ?? filmById(show.movieId),
    key = { hallId: hall.id, start, performanceId: show.performanceId };
  const [choice, setChoice] = useState(initialCategory);
  const tier = show.tiers?.find((t) => t.name === choice) ?? show.tiers?.[0];
  const {
    data: quote,
    error,
    refetch,
  } = useQuery({
    queryKey: ["availability", show.id, show.performanceId, user?.id],
    queryFn: () => api.availability.query(key),
    refetchInterval: (query) =>
      errorCode(query.state.error) === "NOT_FOUND" ? false : 2500,
    staleTime: 0,
    retry: false,
  });
  const taken = useMemo(
      () => (quote ? [...quote.taken, ...quote.held] : undefined),
      [quote],
    ),
    prices = categoryPrices(quote?.prices ?? priceList(hall, start), tier);
  const [code, setCode] = useState("");
  const club = useQuery({
    queryKey: ["club", company.id, user?.id],
    queryFn: () => api.club.query({ companyId: company.id }),
    enabled: !!user && !!company.brand?.club,
    staleTime: 30000,
  });
  const promo = useMutation({
    mutationFn: (value: string) =>
      api.promo.mutate({ companyId: company.id, code: value }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["program"] }),
  });
  const offer = promo.data;
  const stale = !!offer && offer.revision !== company.revision;
  const subtotal = cost(prices, selected);
  const total = offer
    ? selected.reduce(
        (value, id) => value + afterDiscount(prices[id], offer.percent),
        0,
      )
    : subtotal;
  const cutoff = company.brand?.cutoff ?? 0;
  const [reviewed, setReviewed] = useState(company.revision);
  const newTerms = company.revision !== reviewed;
  const reviewing =
    newTerms ||
    stale ||
    promo.isPending ||
    !!promo.error ||
    (!offer && !!code.trim());
  const [accepted, setAccepted] = useState<Prices>({});
  const changed = selected.some(
    (id) => accepted[id] !== undefined && accepted[id] !== prices[id],
  );
  useEffect(() => {
    if (quote)
      setAccepted((previous) =>
        Object.keys(previous).length
          ? previous
          : categoryPrices(quote.prices, tier),
      );
  }, [quote, tier]);
  const mine = quote?.mine;
  const [remaining, tick] = useState(0);
  const lastHold = useRef("");
  useEffect(() => {
    if (!mine || !quote) {
      if (lastHold.current) {
        lastHold.current = "";
        promo.reset();
        setCode("");
        setNote("Hold ended. Check availability before reserving again.");
      }
      tick(0);
      return;
    }
    if (lastHold.current !== mine.id) {
      setSeats(mine.seats);
      lastHold.current = mine.id;
      setNote("");
      focus(null);
    }
    const deadline = performance.now() + mine.expires - quote.serverTime;
    const update = () =>
      tick(Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));
    update();
    const interval = setInterval(update, 500);
    return () => clearInterval(interval);
  }, [mine, quote]);
  const holding = useMutation({
    mutationFn: async (id: string | null) => {
      if (id) await api.release.mutate({ id });
      else await api.hold.mutate({ ...key, seats: selected });
    },
    onSuccess: async (_, id) => {
      setNote("");
      book.reset();
      void client.invalidateQueries({ queryKey: ["program"] });
      if (id) {
        lastHold.current = "";
        promo.reset();
        setCode("");
      }
      await refetch();
    },
    onError: () => void refetch(),
  });
  const [method, selectMethod] = useState<"UPI" | "Card" | "">("");
  const book = useMutation({
    mutationFn: (decline: boolean) =>
      api.book.mutate({
        ...key,
        holdId: mine!.id,
        revision: company.revision,
        promo: offer?.code,
        simulation: method ? { method, expected: total, decline } : undefined,
        category: tier?.name,
        seats: selected,
        version: quote!.version,
      }),
    onSuccess: (ticket) => {
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("lumen-seats");
        channel.postMessage(show.id);
        channel.close();
      }
      success(ticket);
    },
    onError: (cause) => {
      void client.invalidateQueries({ queryKey: ["program"] });
      if (errorCode(cause) === "UNAUTHORIZED") {
        void client.invalidateQueries({ queryKey: ["session"] });
        signIn(selected, tier?.name);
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
      `${lost.join(", ")} became unavailable. ` +
        (lost.length === selected.length
          ? "Choose other seats to continue."
          : "Your remaining seats are still selected."),
    );
    if (preview && lost.includes(preview)) focus(null);
    setSeats((prev) => prev.filter((s) => !lost.includes(s)));
  }, [taken, selected, preview, book.isPending]);
  function toggle(seat: string, openPreview = false) {
    if (mine || holding.isPending) {
      setNote("Release the hold to change seats.");
      return;
    }
    holding.reset();
    if (book.isPending || error || !taken || taken.includes(seat)) return;
    setNote("");
    book.reset();
    if (selected.includes(seat)) {
      setSeats(selected.filter((s) => s !== seat));
      if (preview === seat) focus(null);
    } else if (selected.length === 10)
      setNote("Up to 10 seats can be booked together.");
    else {
      setAccepted((prev) => ({ ...prev, [seat]: prices[seat] }));
      setSeats([...selected, seat].sort(bySeat));
      if (openPreview) focus(seat);
    }
  }
  return (
    <main className="wrap booking-page page">
      <button
        className="back"
        onClick={back}
        disabled={book.isPending || holding.isPending}
      >
        <ChevronLeft />
        Showtimes
      </button>
      <div className="booking-title">
        <div>
          <div className="eyebrow seat-title">{film.title}</div>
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
            prices={prices}
            movieId={film.id}
            artwork={film.theme ? artwork(film, true) : undefined}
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
            <img src={artwork(film)} alt="" />
            <div>
              <h3>{film.title}</h3>
              <p className="muted">
                {film.language || "English"} · {film.duration}
              </p>
              <small>
                {hall.format}
                {film.certificate && " · " + film.certificate}
              </small>
            </div>
          </div>
          {tier && (
            <label className="tier-choice">
              Ticket category
              <Select
                disabled={book.isPending}
                value={tier.name}
                onChange={(e) => {
                  const next = show.tiers?.find(
                    (t) => t.name === e.target.value,
                  );
                  setChoice(next?.name);
                  if (quote) setAccepted(categoryPrices(quote.prices, next));
                  book.reset();
                }}
              >
                {show.tiers?.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ·{" "}
                    {t.price === null ? "Seat pricing" : money(t.price)}
                  </option>
                ))}
              </Select>
              <small>Applies to every seat in this booking.</small>
            </label>
          )}
          {quote && <RateGuide prices={prices} />}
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
                  <span className="mono seat-cost">{money(prices[s])}</span>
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
                    disabled={book.isPending || holding.isPending || !!mine}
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
            {changed && (
              <div role="alert" className="new-quote">
                Seat prices changed. Review your new total before booking.
                <button
                  className="secondary"
                  onClick={() => {
                    setAccepted(prices);
                    book.reset();
                  }}
                >
                  Accept updated prices
                </button>
              </div>
            )}
            {mine && (
              <div className="offer-box">
                {company.brand?.club && club.data && !offer && (
                  <div className="club-preview">
                    <b>
                      Venue member · {club.data.visits}{" "}
                      {club.data.visits === 1 ? "visit" : "visits"}
                    </b>
                    {club.data.visits >= 5 ? (
                      <button
                        className="link"
                        disabled={promo.isPending || book.isPending}
                        onClick={() => {
                          setCode("");
                          promo.mutate(memberCode);
                        }}
                      >
                        Apply member rate · 10% off
                      </button>
                    ) : (
                      <small>
                        {5 - club.data.visits} more completed{" "}
                        {club.data.visits === 4 ? "visit" : "visits"} to unlock
                        10% off.
                      </small>
                    )}
                  </div>
                )}
                {offer ? (
                  <>
                    <div className="row-label">
                      <span>Subtotal</span>
                      <span>{money(subtotal)}</span>
                    </div>
                    <div className="row-label">
                      <span>
                        {giftLabel(offer.code)} · {offer.percent}% off
                      </span>
                      <strong>−{money(subtotal - total)}</strong>
                    </div>
                    <button
                      className="link"
                      disabled={book.isPending}
                      onClick={() => {
                        promo.reset();
                        setCode("");
                        book.reset();
                      }}
                    >
                      Remove code
                    </button>
                  </>
                ) : (
                  <div className="offer-input">
                    <input
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          code.trim() &&
                          !promo.isPending
                        ) {
                          event.preventDefault();
                          promo.mutate(code.trim());
                        }
                      }}
                      value={code}
                      maxLength={24}
                      autoComplete="off"
                      aria-label="Promo or gift code"
                      placeholder="Promo or gift code"
                      disabled={book.isPending || promo.isPending}
                      onChange={(e) => {
                        setCode(e.target.value.toUpperCase());
                        promo.reset();
                        book.reset();
                      }}
                    />
                    <button
                      className="secondary"
                      disabled={
                        book.isPending || promo.isPending || !code.trim()
                      }
                      onClick={() => promo.mutate(code.trim())}
                    >
                      Apply
                    </button>
                  </div>
                )}
                {promo.error && (
                  <Notice>
                    {message(promo.error)} Clear the code to continue without
                    it.
                  </Notice>
                )}
                {stale && (
                  <Notice>
                    Remove the code and apply it again to check the latest
                    discount.
                  </Notice>
                )}
              </div>
            )}
            <div className="row-label">
              <b>Total</b>
              <strong>{money(total)}</strong>
            </div>
            {company.brand && (
              <p className="booking-policy">
                {cutoff !== -1 && deadline(start, cutoff) <= Date.now()
                  ? "The cancellation window has closed. This booking is final."
                  : policy(cutoff) + "."}
              </p>
            )}
            {newTerms && (
              <div className="new-quote">
                This venue updated its settings. Review the cancellation policy
                and total.
                <button
                  className="secondary"
                  onClick={() => {
                    setReviewed(company.revision);
                    book.reset();
                  }}
                >
                  Accept updated terms
                </button>
              </div>
            )}
            {quote?.other && (
              <div className="hold-info">
                <span>
                  You have seats held for another show. Only one hold is
                  available at a time.
                </span>
                <button
                  className="link"
                  disabled={holding.isPending}
                  onClick={() => holding.mutate(quote.other!)}
                >
                  Release other hold
                </button>
              </div>
            )}
            {mine && (
              <div className="hold-info">
                <span>
                  Seats held for{" "}
                  <strong role="timer">
                    {Math.floor(remaining / 60)}:
                    {String(remaining % 60).padStart(2, "0")}
                  </strong>
                </span>
                <button
                  className="link"
                  disabled={book.isPending || holding.isPending}
                  onClick={() => holding.mutate(mine.id)}
                >
                  Release hold
                </button>
              </div>
            )}
            {mine && (
              <div className="test-method">
                <label className="tier-choice">
                  Checkout
                  <Select
                    value={method}
                    disabled={book.isPending}
                    onChange={(e) => {
                      selectMethod(e.target.value as typeof method);
                      book.reset();
                      setNote("");
                    }}
                  >
                    <option value="">Free demo booking</option>
                    <option value="UPI">Test payment · UPI</option>
                    <option value="Card">Test payment · Card</option>
                  </Select>
                </label>
                {method && (
                  <p>
                    Simulator only. No money moves.{" "}
                    <button
                      className="link"
                      disabled={
                        reviewing ||
                        !remaining ||
                        book.isPending ||
                        changed ||
                        !!error ||
                        holding.isPending
                      }
                      onClick={() => book.mutate(true)}
                    >
                      Simulate decline
                    </button>
                  </p>
                )}
              </div>
            )}
            <Notice>{note || message(holding.error || book.error)}</Notice>
            <button
              className="primary"
              onClick={() =>
                user
                  ? mine
                    ? book.mutate(false)
                    : holding.mutate(null)
                  : signIn(selected, tier?.name)
              }
              disabled={
                holding.isPending ||
                (!!mine && reviewing) ||
                !!quote?.other ||
                (!!mine &&
                  (remaining === 0 || selected.join() !== mine.seats.join())) ||
                changed ||
                !taken ||
                !selected.length ||
                !!error ||
                book.isPending
              }
            >
              <TicketIcon size={19} />
              {holding.isPending
                ? "Updating…"
                : book.isPending
                  ? "Processing…"
                  : !user
                    ? "Sign in to book"
                    : mine
                      ? method
                        ? "Test pay " + money(total)
                        : "Confirm booking"
                      : "Hold seats"}
            </button>
            <small>
              {mine
                ? method
                  ? "Includes a sample invoice and simulated refund on cancellation."
                  : "Demo booking · No payment required"
                : "Hold for up to 5 minutes, then confirm. No payment required."}
            </small>
          </div>
        </aside>
      </div>
    </main>
  );
}

function RateGuide({ prices }: { prices: Prices }) {
  const values = new Set(Object.values(prices));
  if (values.size === 1)
    return <p className="muted rate-guide">{priceRange(prices)} per seat</p>;
  const rows = Array.from(new Set(Object.keys(prices).map((id) => id[0])));
  return (
    <details className="rate-guide">
      <summary>Seat prices · {priceRange(prices)}</summary>
      <dl>
        {rows.map((row) => {
          const ids = Object.keys(prices)
            .filter((id) => id[0] === row)
            .sort(bySeat);
          const runs: string[][] = [];
          for (const id of ids) {
            const last = runs.at(-1);
            if (last && prices[last[0]] === prices[id]) last.push(id);
            else runs.push([id]);
          }
          return runs.map((group) => (
            <div key={group[0]}>
              <dt>
                {group.length === ids.length
                  ? "Row " + row
                  : group.length === 1
                    ? group[0]
                    : group[0] + "–" + group.at(-1)}
              </dt>
              <dd>{money(prices[group[0]])}</dd>
            </div>
          ));
        })}
      </dl>
    </details>
  );
}
