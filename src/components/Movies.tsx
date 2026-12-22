import { Atmosphere } from "./Motion";
import { artwork, programmeFilms } from "@/lib/events";
import { capacity } from "@/lib/seatPlan";
import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  ArrowUpRight,
  Ticket,
  Star,
  Search,
  LayoutGrid,
  List,
} from "lucide-react";
import {
  featured as originals,
  films as defaults,
  formats,
  date,
  time,
  type Film,
} from "@/lib/catalog";
import { Modal, Select } from "./UI";
import type { Program } from "@/lib/api";

export function Meta({ film }: { film: Film }) {
  return (
    <div className="meta">
      {film.rating && (
        <>
          <strong>
            <Star size={17} fill="currentColor" />
            {film.rating}
            <span>/10</span>
          </strong>
          <i />
        </>
      )}
      {!!film.year && (
        <>
          <span>{film.year}</span>
          <i />
        </>
      )}
      <span>{film.duration}</span>
      <i />
      <span>{film.genre.join(" · ")}</span>
      {film.certificate && <span className="cert">{film.certificate}</span>}
    </div>
  );
}
export function BookButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="primary" onClick={onClick}>
      <Ticket size={20} />
      Book tickets
    </button>
  );
}
type Pick = (film: Film, format?: string) => void;
export function Movies({
  book,
  inspect,
  program,
}: {
  book: Pick;
  inspect: Pick;
  program?: Program;
}) {
  const [slide, setSlide] = useState(0),
    [list, setList] = useState(false),
    [genre, setGenre] = useState(""),
    [format, setFormat] = useState("");
  const films: Film[] = program
    ? programmeFilms(program.shows, defaults)
    : defaults;
  const featured = [
    ...films.filter((f) => f.theme),
    ...originals.filter((f) => films.includes(f)),
  ].slice(0, 6);
  if (!featured.length) featured.push(...films.slice(0, 1));
  const current = slide < featured.length ? slide : 0;
  const film = featured[current];
  if (!film)
    return (
      <main className="wrap page">
        <h1>Upcoming events</h1>
        <p className="muted">There are no upcoming shows at this venue yet.</p>
      </main>
    );
  const visible = films.filter(
    (f) =>
      (!genre || f.genre.includes(genre)) &&
      (!format ||
        program?.shows.some(
          (s) => s.movieId === f.id && s.hall.format === format,
        )),
  );
  return (
    <main className="programme">
      <section className="hero" aria-label="Featured events">
        <div className="scene" key={film.id}>
          <img
            className={film.theme ? "art custom-art" : "art"}
            src={artwork(film, true)}
            alt=""
            fetchPriority="high"
          />
          <Atmosphere scene={film.id} />
        </div>
        <div className="hero-inner wrap">
          <div className="hero-info" aria-live="polite" key={film.id}>
            <div className="eyebrow">
              {film.kind ?? "Featured film"}
              {film.certificate && (
                <span className="cert">{film.certificate}</span>
              )}
            </div>
            <h1 className={film.theme ? "custom-title" : film.id}>
              {film.title}
            </h1>
            <Meta film={film} />
            <p className="line-clamp-3">{film.description || film.cast}</p>
            <div className="flex items-center gap-3">
              <BookButton onClick={() => book(film)} />
              <button className="secondary" onClick={() => inspect(film)}>
                <Info size={19} />
                More info
              </button>
            </div>
          </div>
          {featured.length > 1 && (
            <div
              className="hero-foot"
              role="group"
              aria-label="Choose a featured event"
            >
              <button
                className="circle"
                aria-label="Previous title"
                onClick={() =>
                  setSlide((current + featured.length - 1) % featured.length)
                }
              >
                <ChevronLeft size={19} />
              </button>
              <button
                className="circle"
                aria-label="Next title"
                onClick={() => setSlide((current + 1) % featured.length)}
              >
                <ChevronRight size={19} />
              </button>
              <span className="counter mono">
                {String(current + 1).padStart(2, "0")}
                <span className="frame-track">
                  <span
                    style={{
                      width: ((current + 1) * 100) / featured.length + "%",
                    }}
                  />
                </span>
                <span>{String(featured.length).padStart(2, "0")}</span>
              </span>
              <div className="frame-strip">
                {featured.map((f, i) => (
                  <button
                    key={f.id}
                    aria-label={"Show " + f.title}
                    title={f.title}
                    aria-pressed={current === i}
                    onClick={() => setSlide(i)}
                  >
                    <img alt="" src={artwork(f, true)} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
      <section className="wrap collection">
        <div className="section-head">
          <h2>
            {films.some((f) => f.kind && f.kind !== "Movie")
              ? "Upcoming"
              : "Now showing"}{" "}
            <span className="mono" aria-live="polite">
              {String(visible.length).padStart(2, "0")}
            </span>
          </h2>
          <div className="filters">
            <Select
              aria-label="Filter by genre"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
            >
              <option value="">All genres</option>
              {Array.from(new Set(films.flatMap((f) => f.genre)))
                .sort()
                .map((g) => (
                  <option key={g}>{g}</option>
                ))}
            </Select>
            <Select
              aria-label="Filter by format"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              <option value="">All formats</option>
              {formats.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </Select>
          </div>
          <div className="view-mode" role="group" aria-label="Programme layout">
            <button
              aria-pressed={!list}
              onClick={() => setList(false)}
              aria-label="Poster grid"
            >
              <LayoutGrid size={17} />
            </button>
            <button
              aria-pressed={list}
              onClick={() => setList(true)}
              aria-label="List with next showtimes"
            >
              <List size={19} />
            </button>
          </div>
        </div>
        <div className={list ? "movie-list" : "poster-grid"}>
          {visible.map((f) => {
            const next = list
              ? program?.shows.find(
                  (s) =>
                    s.movieId === f.id &&
                    (!format || s.hall.format === format) &&
                    s.sold + s.held < capacity(s.hall),
                )
              : undefined;
            return (
              <button
                key={f.id}
                className="poster"
                onClick={() => book(f, format)}
                aria-label={"Book tickets for " + f.title}
              >
                <div className="cover">
                  <img src={artwork(f)} alt={f.title} />
                  {f.rating && !list && (
                    <span className="poster-rating">
                      <Star size={13} fill="currentColor" />
                      {f.rating}
                    </span>
                  )}

                  <span className="quick">
                    <Ticket size={18} />
                    Book tickets
                  </span>
                </div>
                <div className="poster-copy">
                  <h3>
                    {f.title}
                    {!list && <ArrowUpRight size={17} />}
                  </h3>
                  <div className="poster-meta">
                    {list && f.rating && (
                      <span className="score">
                        <Star size={14} fill="currentColor" />
                        {f.rating}
                      </span>
                    )}
                    <span>{f.genre[0]}</span>
                    <span className="mono">{f.duration}</span>
                  </div>
                </div>
                {list && (
                  <>
                    <span className="next-show">
                      <small>Next available</small>
                      <span className="mono">
                        {next
                          ? date(next.start) + " · " + time(next.start)
                          : program
                            ? "No shows"
                            : "Loading…"}
                      </span>
                    </span>
                    <span className="secondary">Showtimes</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        {!visible.length && (
          <p className="empty">
            No matching shows.{" "}
            <button
              className="link"
              onClick={() => {
                setGenre("");
                setFormat("");
              }}
            >
              Clear filters
            </button>
          </p>
        )}
      </section>
    </main>
  );
}

export function Details({
  film,
  close,
  book,
}: {
  film: Film;
  close: () => void;
  book: Pick;
}) {
  return (
    <Modal title={film.title} close={close} wide>
      <div className="details">
        <img src={artwork(film)} alt="" />
        <div>
          <h2>{film.title}</h2>
          <div className="muted mt-1">
            {[
              film.year,
              film.language || "English",
              film.duration,
              film.certificate,
              film.kind,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <p className="my-5">{film.description}</p>
          {film.director && (
            <p className="muted text-sm mb-1">
              <b>Directed by</b> {film.director}
            </p>
          )}
          {film.cast && (
            <p className="muted text-sm mb-6">
              <b>{film.kind ? "Featuring" : "Starring"}</b> {film.cast}
            </p>
          )}
          <BookButton onClick={() => book(film)} />
        </div>
      </div>
    </Modal>
  );
}

export function SearchBox({
  close,
  pick,
  program,
}: {
  program?: Program;
  close: () => void;
  pick: Pick;
}) {
  const [text, change] = useState("");
  const results = (
    program ? programmeFilms(program.shows, defaults) : defaults
  ).filter((f) => f.title.toLowerCase().includes(text.toLowerCase().trim()));
  return (
    <Modal title="Search movies and events" close={close}>
      <h2>Search movies and events</h2>
      <label className="search-field">
        <Search size={18} />
        <input
          placeholder="Movie or event title"
          aria-label="Movie or event title"
          value={text}
          onChange={(e) => change(e.target.value)}
          autoFocus
        />
      </label>
      {results.map((f) => (
        <button className="result" key={f.id} onClick={() => pick(f)}>
          <img src={artwork(f)} alt="" />
          <div>
            {f.title}
            <small>
              {f.duration} · {f.genre[0]}
            </small>
          </div>
        </button>
      ))}
      {!results.length && <p className="muted">No titles match this search.</p>}
    </Modal>
  );
}
