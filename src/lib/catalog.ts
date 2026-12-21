import type { Tier } from "./events";
import type { Hall } from "@/server/schema";
export const films = [
  {
    id: "dune",
    title: "Dune: Part Two",
    genre: ["Sci-Fi", "Adventure"],
    duration: "2h 46m",
    rating: "8.5",
    certificate: "UA",
    year: 2024,
    director: "Denis Villeneuve",
    cast: "Timothée Chalamet, Zendaya, Rebecca Ferguson",
    description:
      "Paul Atreides joins the Fremen on a path of revenge that could cost him the future he sees with Chani.",
  },
  {
    id: "batman",
    title: "The Batman",
    genre: ["Action", "Crime"],
    duration: "2h 56m",
    rating: "7.8",
    certificate: "UA",
    year: 2022,
    director: "Matt Reeves",
    cast: "Robert Pattinson, Zoë Kravitz, Paul Dano",
    description:
      "A trail of cryptic clues takes Batman into Gotham’s underworld, where the city’s secrets reach closer to home than he expects.",
  },
  {
    id: "interstellar",
    title: "Interstellar",
    genre: ["Sci-Fi", "Adventure", "Drama"],
    duration: "2h 49m",
    rating: "8.7",
    certificate: "UA",
    year: 2014,
    director: "Christopher Nolan",
    cast: "Matthew McConaughey, Anne Hathaway, Jessica Chastain",
    description:
      "A team of explorers travels through a wormhole in space in an attempt to ensure humanity’s survival.",
  },
  {
    id: "spider",
    title: "Spider-Man: Across the Spider-Verse",
    genre: ["Animation", "Action", "Adventure"],
    duration: "2h 20m",
    rating: "8.6",
    certificate: "U",
    year: 2023,
    director: "Joaquim Dos Santos, Kemp Powers, Justin K. Thompson",
    cast: "Shameik Moore, Hailee Steinfeld, Oscar Isaac",
    description:
      "Miles Morales crosses the multiverse and discovers a whole society of Spider-People with a very different idea of what it means to be a hero.",
  },
  {
    id: "oppenheimer",
    title: "Oppenheimer",
    genre: ["Biography", "Drama", "History"],
    duration: "3h 00m",
    rating: "8.3",
    certificate: "UA",
    year: 2023,
    director: "Christopher Nolan",
    cast: "Cillian Murphy, Emily Blunt, Robert Downey Jr.",
    description:
      "Physicist J. Robert Oppenheimer leads a secret wartime project that changes the course of history and shadows the rest of his life.",
  },
];
export type Film = (typeof films)[number] & {
  kind?: string;
  language?: string;
  theme?: string;
};
export const filmById = (id: string, catalogue: Film[] = films): Film =>
  catalogue.find((f) => f.id === id) ??
  films.find((f) => f.id === id) ?? {
    ...films[0],
    id,
    title: "Event",
    theme: "Jade",
    kind: "Event",
    description: "",
    rating: "",
  };
export const featured = ["interstellar", "dune", "batman"].map((id) =>
  filmById(id),
);
export const formats = ["IMAX", "Dolby Atmos", "2D"] as const;
export type Show = {
  performanceId?: string;
  film?: Film;
  tiers?: Tier[];
  hall: Hall;
  movieId: string;
  start: number;
  id: string;
};
export type TestPayment = {
  id: string;
  method: "UPI" | "Card";
  amount: number;
};
export type Ticket = {
  rating?: number | null;
  feedback?: string | null;
  terms?: import("./brand").Terms;
  payment?: TestPayment;
  entryCode?: string;
  checkedAt?: number | null;
  cancelledAt?: number | null;
  ends?: number;
  film?: Film;
  category?: string | null;
  venue?: { name: string; city: string };
  bookingId: string;
  bookedAt: number;
  movieId: string;
  start: number;
  hall: Hall;
  price: number;
  seats: string[];
  seatPrices: Record<string, number>;
};
export const money = (value: number) => "₹" + value.toLocaleString("en-IN");
export function date(
  ms: number,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "short",
  },
) {
  return new Date(ms).toLocaleString("en-IN", {
    ...options,
    timeZone: "Asia/Kolkata",
  });
}
export const time = (ms: number) =>
  date(ms, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
export const rowName = (r: number) => String.fromCharCode(65 + r);
export const label = (row: number, col: number) => rowName(row) + (col + 1);
export const showId = (hall: string, start: number) => hall + "_" + start;
export const allSeats = (hall: Hall) =>
  hall.layout?.flatMap((row, r) => row.map((_, c) => label(r, c))) ??
  Array.from({ length: hall.cols * hall.rows }, (_, i) =>
    label(Math.floor(i / hall.cols), i % hall.cols),
  );
export const bySeat = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true });
export function aisleAfter(cols: number) {
  const width = Math.round(cols / 4);
  return cols < 9 ? [Math.floor(cols / 2)] : [width, cols - width];
}
