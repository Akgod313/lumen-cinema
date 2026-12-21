import { ArrowUpRight } from "lucide-react";
import { venuePath, tint, type Brand } from "@/lib/brand";
import type { Program } from "@/lib/api";
import { date, time, filmById } from "@/lib/catalog";
import { capacity } from "@/lib/seatPlan";

export function Identity({ name, brand }: { name: string; brand: Brand }) {
  return (
    <span className="venue-mark" style={tint(brand)}>
      {brand.logo ? <img alt="" src={brand.logo} /> : <i>{name.slice(0, 1)}</i>}
      <strong>{name}</strong>
    </span>
  );
}
export function TicketStrip({ name, brand }: { name: string; brand: Brand }) {
  return (
    <div style={tint(brand)} className={"ticket-strip look-" + brand.look}>
      <Identity name={name} brand={brand} />
      <span>{brand.note || "Admission pass"}</span>
    </div>
  );
}
export function Widget({ program }: { program: Program }) {
  const { company: c, shows } = program,
    link = venuePath(c.id, c.slug);
  const list = shows
    .filter((s) => s.start > Date.now() && s.sold + s.held < capacity(s.hall))
    .slice(0, 6);
  return (
    <main className="venue-widget" style={tint(c.brand)}>
      <header>
        {c.brand ? (
          <Identity name={c.name} brand={c.brand} />
        ) : (
          <h2>{c.name}</h2>
        )}
        <p>{c.brand?.headline || c.city}</p>
      </header>
      {list.length ? (
        list.map((s) => (
          <a
            key={s.id}
            href={
              link +
              (link.includes("?") ? "&" : "?") +
              "show=" +
              encodeURIComponent(s.id)
            }
            rel="noopener noreferrer"
            target="_blank"
          >
            <span>
              <b>{(s.film ?? filmById(s.movieId)).title}</b>
              <small>
                {s.hall.name} · {date(s.start)} · {time(s.start)} IST
              </small>
            </span>
            <ArrowUpRight size={18} />
          </a>
        ))
      ) : (
        <p>No available shows right now.</p>
      )}
      <a className="link" href={link} rel="noopener noreferrer" target="_blank">
        View full programme <ArrowUpRight size={16} />
      </a>
    </main>
  );
}
