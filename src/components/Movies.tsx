import { capacity } from "@/lib/seatPlan";
import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Ticket,
  Star,
  Search,
  LayoutGrid,
  List,
} from "lucide-react";
import { featured, films, formats, date, time, type Film } from "@/lib/catalog";
import { Modal, Select } from "./UI";
import type { Program } from "@/lib/api";

export function Meta({ film }: { film: Film }) {
  return (
    <div className="meta">
      <strong>
        <Star size={17} fill="currentColor" />
        {film.rating}
        <span>/10</span>
      </strong>
      <i />
      <span className="mono">{film.duration}</span>
      <i />
      {film.genre.join(", ")}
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
  const film = featured[slide];
  const visible = films.filter(
    (f) =>
      (!genre || f.genre.includes(genre)) &&
      (!format ||
        program?.shows.some(
          (s) => s.movieId === f.id && s.hall.format === format,
        )),
  );
  return (
    <main className="wrap programme">
      <section className="hero" aria-label="Featured movies">
        <img
          className="art"
          key={film.id}
          src={`/art/${film.id}-wide.webp`}
          alt=""
          fetchPriority="high"
        />
        <div className="hero-inner">
          <div className="hero-info" aria-live="polite" key={film.id}>
            <div className="eyebrow">
              Featured film <span className="cert">{film.certificate}</span>
            </div>
            <h1 className={film.id}>{film.title}</h1>
            <Meta film={film} />
            <p>{film.description}</p>
            <div className="flex items-center gap-3">
              <BookButton onClick={() => book(film)} />
              <button className="secondary" onClick={() => inspect(film)}>
                <Info size={19} />
                Film details
              </button>
            </div>
          </div>
          <div
            className="hero-foot"
            role="group"
            aria-label="Choose a featured film"
          >
            <button
              className="circle"
              aria-label="Previous movie"
              onClick={() =>
                setSlide((slide + featured.length - 1) % featured.length)
              }
            >
              <ChevronLeft size={21} />
            </button>
            <div className="pages">
              {featured.map((f, i) => (
                <button
                  key={f.id}
                  aria-label={"Show " + f.title}
                  aria-pressed={slide === i}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
            <button
              className="circle"
              aria-label="Next movie"
              onClick={() => setSlide((slide + 1) % featured.length)}
            >
              <ChevronRight size={21} />
            </button>
            <span className="counter mono">
              {String(slide + 1).padStart(2, "0")}{" "}
              <span>/ {String(featured.length).padStart(2, "0")}</span>
            </span>
          </div>
        </div>
      </section>
      <section className="collection">
        <div className="section-head">
          <h2>
            Now showing{" "}
            <span className="mono" aria-live="polite">
              {visible.length}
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
          <div className="view-mode" role="group" aria-label="Movie layout">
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
                    s.sold < capacity(s.hall),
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
                  <img src={`/art/${f.id}.webp`} alt={f.title} />

                  <span className="quick">
                    <Ticket size={18} />
                    Book tickets
                  </span>
                </div>
                <div className="poster-copy">
                  <h3>{f.title}</h3>
                  <div className="poster-meta">
                    <span className="score">
                      <Star size={14} fill="currentColor" />
                      {f.rating}
                    </span>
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
        <img src={`/art/${film.id}.webp`} alt="" />
        <div>
          <h2>{film.title}</h2>
          <div className="muted mt-1">
            {film.year} · English · {film.duration} · {film.certificate}
          </div>
          <p className="my-5">{film.description}</p>
          <p className="muted text-sm mb-1">
            <b>Directed by</b> {film.director}
          </p>
          <p className="muted text-sm mb-6">
            <b>Starring</b> {film.cast}
          </p>
          <BookButton onClick={() => book(film)} />
        </div>
      </div>
    </Modal>
  );
}

export function SearchBox({ close, pick }: { close: () => void; pick: Pick }) {
  const [text, change] = useState("");
  const results = films.filter((f) =>
    f.title.toLowerCase().includes(text.toLowerCase().trim()),
  );
  return (
    <Modal title="Search movies" close={close}>
      <h2>Search movies</h2>
      <label className="search-field">
        <Search size={18} />
        <input
          placeholder="Movie title"
          aria-label="Movie title"
          value={text}
          onChange={(e) => change(e.target.value)}
          autoFocus
        />
      </label>
      {results.map((f) => (
        <button className="result" key={f.id} onClick={() => pick(f)}>
          <img src={`/art/${f.id}.webp`} alt="" />
          <div>
            {f.title}
            <small>
              {f.duration} · {f.genre[0]}
            </small>
          </div>
        </button>
      ))}
      {!results.length && <p className="muted">No movies match this search.</p>}
    </Modal>
  );
}
