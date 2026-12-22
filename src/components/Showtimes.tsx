import { WaitButton } from "./Engagement";
import type { Result } from "@/lib/api";
import { artwork, eventPrices } from "@/lib/events";
import { priceList, priceRange } from "../lib/pricing";
import { capacity, planSize } from "@/lib/seatPlan";
import { useState } from "react";
import { ChevronLeft, MapPin } from "lucide-react";
import { date, time, money, filmById, type Film } from "@/lib/catalog";
import type { Hall } from "@/server/schema";
import type { Program, Screening } from "@/lib/api";
import { Select } from "./UI";

export type FindShow = {
  film?: Film;
  room?: Hall;
  format?: string;
  day?: string;
};
export function Showtimes({
  signedIn,
  signIn,
  inbox,
  program,
  criteria,
  choose,
  back,
}: {
  program: Program;
  criteria: FindShow;
  signedIn: boolean;
  signIn: () => void;
  inbox?: Result["inbox"];
  choose: (show: Screening, format: string) => void;
  back: () => void;
}) {
  const { film, room } = criteria;
  const [format, setFormat] = useState(criteria.format || "");
  const matches = program.shows.filter(
    (s) => (!room || s.hall.id === room.id) && (!film || s.movieId === film.id),
  );
  const filtered = matches.filter((s) => !format || s.hall.format === format);
  const days = [...new Set(filtered.map((s) => date(s.start)))];
  const [picked, pick] = useState(criteria.day || "");
  const active = days.includes(picked) ? picked : days[0];
  const results = filtered.filter((s) => date(s.start) === active);
  const groups = [
    ...new Set(results.map((s) => (film ? s.hall.id : s.movieId))),
  ];
  return (
    <main className="wrap page narrow">
      <button className="back" onClick={back}>
        <ChevronLeft />
        {film ? "Programme" : "Venues"}
      </button>
      <div className="film-head">
        {film && (
          <div
            className="show-art"
            aria-hidden="true"
            style={{
              backgroundImage:
                "url(" +
                JSON.stringify(
                  artwork(
                    film,
                    !!film.theme ||
                      ["interstellar", "batman", "dune"].includes(film.id),
                  ),
                ) +
                ")",
            }}
          />
        )}
        {film && <img src={artwork(film)} alt="" />}
        <div>
          <p className="eyebrow">Choose a showtime</p>
          <h1>{film?.title || room?.name}</h1>
          <p className="muted">
            {film
              ? [
                  film.language || "English",
                  film.certificate,
                  film.duration,
                  film.genre.join(", "),
                ]
                  .filter(Boolean)
                  .join(" · ")
              : `${program.company.city} · ${room?.format} · ${capacity(room!)} seats`}
          </p>
        </div>
      </div>
      <div className="schedule-head">
        <div className="days">
          {days.map((d) => (
            <button
              key={d}
              aria-pressed={active === d}
              onClick={() => pick(d)}
              className={active === d ? "active" : ""}
            >
              <span>{d === date(Date.now()) ? "Today" : d.split(",")[0]}</span>
              <b>{d.split(",").at(-1)}</b>
            </button>
          ))}
        </div>
        {film && (
          <Select
            aria-label="Select format"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            <option value="">All formats</option>
            {Array.from(new Set(matches.map((s) => s.hall.format))).map((f) => (
              <option key={f}>{f}</option>
            ))}
          </Select>
        )}
      </div>
      <div className="stack">
        {groups.map((id) => {
          const shows = results.filter(
            (s) => (film ? s.hall.id : s.movieId) === id,
          );
          const hall = shows[0].hall,
            movie = shows[0].film ?? filmById(shows[0].movieId);
          return (
            <article className="show-row panel" key={id}>
              {room && <img src={artwork(movie)} alt="" />}
              <div className="show-desc">
                <h3>{film ? hall.name : movie.title}</h3>
                <p className="muted mono">
                  {film
                    ? hall.format
                    : movie.duration + " · " + (movie.language || "English")}
                </p>
              </div>
              <div className="slots">
                {shows.map((s) =>
                  s.sold + s.held >= capacity(s.hall) ? (
                    <WaitButton
                      key={s.id}
                      show={s}
                      held={s.sold < capacity(s.hall)}
                      user={signedIn}
                      signIn={signIn}
                      inbox={inbox}
                    />
                  ) : (
                    <button
                      key={s.id}
                      className="slot"
                      onClick={() => choose(s, format)}
                    >
                      <span>{time(s.start)}</span>
                      <small className="show-price">
                        {priceRange(
                          eventPrices(priceList(hall, s.start), s.tiers),
                        )}
                      </small>
                      <small>
                        {capacity(s.hall) - s.sold - s.held + " available"}
                      </small>
                    </button>
                  ),
                )}
              </div>
            </article>
          );
        })}
        {!results.length && (
          <p className="empty">
            No shows available.{" "}
            {format && (
              <button className="link" onClick={() => setFormat("")}>
                See other formats
              </button>
            )}
          </p>
        )}
      </div>
      {results.some((s) => s.sold + s.held >= capacity(s.hall)) && (
        <p className="hint">
          Join the waitlist to see openings in My tickets while Lumen is open.
          Joining does not reserve a seat.
        </p>
      )}
      <p className="hint">All showtimes are in India Standard Time.</p>
    </main>
  );
}
export function Cinemas({
  program,
  choose,
}: {
  program: Program;
  choose: (hall: Hall) => void;
}) {
  return (
    <main className="wrap page">
      <div className="eyebrow">
        <MapPin size={15} />
        {program.company.city}
      </div>
      <h1>Our venues</h1>

      <div className="hall-grid">
        {program.rooms.map((h) => (
          <article className="panel room-card venue" key={h.id}>
            <Auditorium hall={h} />
            <p className="eyebrow mb-2">{h.format}</p>
            <h3>{h.name}</h3>
            <p className="muted mono mt-1">
              {capacity(h)} seats ·{" "}
              {program.shows.some((s) => s.hall.id === h.id && s.tiers) ||
              h.pricing?.rules.length
                ? "Prices by show"
                : money(h.price) + " per seat"}
            </p>
            <button
              className="secondary mt-6"
              onClick={() => choose(h)}
              aria-label={"View showtimes at " + h.name}
            >
              View showtimes
            </button>
          </article>
        ))}
      </div>
    </main>
  );
}

// A small engraving of each hall using its actual seat count.
function Auditorium({ hall }: { hall: Hall }) {
  const width = hall.layout ? planSize(hall.layout).width : 0;
  const screen =
    hall.format === "IMAX" ? 188 : hall.format === "2D" ? 128 : 158;
  return (
    <svg
      className="auditorium"
      viewBox="-190 0 380 140"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      {[-1, 1].map((side) => (
        <g key={side} transform={`scale(${side},1)`}>
          <path
            d="M0 13H102L186 -8 M0 17H102L190 -4 M102 17V77L193 117 M108 16V80 M126 11V87 M150 6V98 M179 0V110"
            opacity=".6"
          />
          {[120, 142, 170].map((x, i) => (
            <path
              key={x}
              d={`M${x} ${25 - i * 4}v${44 + i * 9}m-4 -${44 + i * 9}v${44 + i * 9}`}
            />
          ))}
        </g>
      ))}
      <rect
        x={-screen / 2}
        y="24"
        width={screen}
        height="48"
        rx="2"
        fill="currentColor"
        fillOpacity=".08"
      />
      <image href="/mark.svg?v=7" x="-14" y="36" width="28" height="24" />
      {Array.from({ length: hall.rows }, (_, row) => {
        const pitch = 187 / hall.cols;
        return (
          <g
            key={row}
            transform={`translate(0 ${84 + (row * 50) / hall.rows}) scale(${1 + (row * 0.78) / hall.rows})`}
          >
            {Array.from({ length: hall.cols }, (_, col) => {
              if (hall.layout) {
                const point = hall.layout[row][col];
                if (!point) return null;
                const x = ((point[0] / 100 - width / 2) * 187) / (1 + width);
                return (
                  <rect
                    key={col}
                    x={x - pitch * 0.38}
                    y={0}
                    width={pitch * 0.76}
                    height="9"
                    rx="1"
                    fill="var(--bg-surface)"
                    strokeWidth=".75"
                  />
                );
              }
              const x = (col - (hall.cols - 1) / 2) * pitch;
              return (
                <rect
                  key={col}
                  x={x - pitch * 0.42}
                  y="-4"
                  rx="2.5"
                  width={pitch * 0.84}
                  height="12"
                  strokeWidth=".75"
                  fill="var(--bg-surface)"
                />
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
