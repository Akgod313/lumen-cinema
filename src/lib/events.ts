import type { Film } from "./catalog";
import type { Prices } from "./pricing";
export const kinds = [
  "Movie",
  "Concert",
  "Theatre",
  "Comedy",
  "Workshop",
  "Other",
] as const;
export const themes = ["Jade", "Amber", "Violet", "Ocean"] as const;
export type Listing = {
  title: string;
  kind: (typeof kinds)[number];
  minutes: number;
  language: string;
  description: string;
  theme: (typeof themes)[number];
  artist: string;
  genre: string;
};
export type Tier = { name: string; price: number | null };
export function asFilm(id: string, d: Listing): Film {
  return {
    id,
    title: d.title,
    language: d.language,
    theme: d.theme,
    kind: d.kind,
    genre: [d.kind, ...(d.genre && d.genre !== d.kind ? [d.genre] : [])],
    duration: Math.floor(d.minutes / 60)
      ? Math.floor(d.minutes / 60) +
        "h" +
        (d.minutes % 60 ? " " + (d.minutes % 60) + "m" : "")
      : d.minutes + "m",
    description: d.description,
    rating: "",
    year: 0,
    certificate: "",
    director: "",
    cast: d.artist,
  };
}
export function categoryPrices(base: Prices, tier?: Tier): Prices {
  const price = tier?.price;
  return price == null
    ? base
    : Object.fromEntries(Object.keys(base).map((k) => [k, price]));
}
export function eventPrices(base: Prices, tiers?: Tier[]): Prices {
  return tiers?.length
    ? Object.fromEntries(
        tiers.flatMap((tier, i) =>
          tier.price == null
            ? Object.entries(base)
            : [[String(i), tier.price] as [string, number]],
        ),
      )
    : base;
}

export function programmeFilms(
  shows: { movieId: string; film?: Film }[],
  defaults: Film[],
) {
  const ids = new Set(shows.map((s) => s.movieId));
  return [
    ...new Map(
      shows.filter((s) => s.film).map((s) => [s.movieId, s.film!]),
    ).values(),
    ...defaults.filter((f) => ids.has(f.id)),
  ];
}
// Local poster artwork keeps customer browsers independent of third-party image hosts.
export function artwork(film: Film, wide = false) {
  if (!film.theme) return "/art/" + film.id + (wide ? "-wide" : "") + ".webp";
  const [base, accent, light] = {
    Jade: ["#052d31", "#039983", "#c6ffbc"],
    Amber: ["#441422", "#ee5022", "#ffe2a0"],
    Ocean: ["#041937", "#2670d2", "#a5f6ff"],
    Violet: ["#201240", "#8052d3", "#ffc8e8"],
  }[film.theme as (typeof themes)[number]];
  const w = wide ? 1080 : 540,
    h = wide ? 560 : 810;
  const title = Array.from(film.title)
    .slice(0, 36)
    .join("")
    .replace(/[&<>]/g, (ch) =>
      ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : "&gt;",
    );
  const motif = Array.from(
    { length: 27 },
    (_, i) =>
      '<ellipse cx="' +
      w * 0.55 +
      '" cy="' +
      h * 0.44 +
      '" rx="' +
      (85 + i * 7) +
      '" ry="' +
      (185 + i * 3) +
      '" transform="rotate(' +
      (i * 4 + film.title.length) +
      " " +
      w * 0.55 +
      " " +
      h * 0.44 +
      ')" opacity="' +
      (0.35 + i * 0.019) +
      '"/>',
  ).join("");
  return (
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="bg" x2=".3" y2="1"><stop stop-color="${accent}"/><stop offset="1" stop-color="${base}"/></linearGradient><radialGradient id="orb" cx=".33" cy=".25" r=".8"><stop stop-color="${light}"/><stop offset=".56" stop-color="${accent}"/><stop offset="1" stop-color="${base}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#bg)"/><g stroke="${light}" stroke-width="1.5" fill="none">${motif}</g><circle cx="${w * 0.55}" cy="${h * 0.44}" r="105" fill="url(#orb)"/>${wide ? "" : '<text x="40" y="63" fill="' + light + '" font-family="sans-serif" letter-spacing="6" font-size="19">LUMEN / ' + film.kind?.toUpperCase() + '</text><text x="38" y="740" fill="' + light + '" font-family="sans-serif" font-weight="bold" font-size="' + Math.min(55, 710 / Math.max(1, film.title.length)) + '">' + title + "</text>"}</svg>`,
    )
  );
}
