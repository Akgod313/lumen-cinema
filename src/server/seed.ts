import type { SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import type { BatchItem } from "drizzle-orm/batch";
import { eq } from "drizzle-orm";
import {
  users,
  halls,
  admissions,
  settings,
  type Hall,
  type Admission,
} from "./schema";
import { demoAccounts } from "../lib/demo";
import { schedule } from "./schedule";
import { allSeats } from "../lib/catalog";
export type DB = SqliteRemoteDatabase;
const rooms: Hall[] = [
  {
    id: "orion",
    name: "Orion Mall · Hall 1",
    rows: 8,
    cols: 14,
    format: "IMAX",
    price: 450,
    rotation: 0,
  },
  {
    id: "forum",
    name: "Forum South · Hall 3",
    rows: 7,
    cols: 12,
    format: "Dolby Atmos",
    price: 320,
    rotation: 1,
  },
  {
    id: "phoenix",
    name: "Phoenix Marketcity · Hall 2",
    rows: 9,
    cols: 16,
    format: "IMAX",
    price: 480,
    rotation: 2,
  },
  {
    id: "garuda",
    name: "Garuda Mall · Hall 4",
    rows: 6,
    cols: 10,
    format: "2D",
    price: 240,
    rotation: 3,
  },
  {
    id: "nexus",
    name: "Nexus Koramangala · Hall 5",
    rows: 8,
    cols: 12,
    format: "Dolby Atmos",
    price: 350,
    rotation: 4,
  },
  {
    id: "studio",
    name: "Indiranagar · Studio 6",
    rows: 5,
    cols: 8,
    format: "2D",
    price: 280,
    rotation: 3,
  },
];
const names = [
  "Aditi Rao",
  "Kabir Singh",
  "Isha Menon",
  "Arjun Shah",
  "Mira Joshi",
  "Anika Das",
  "Rohan Patel",
  "Riya Bose",
  "Dev Kumar",
  "Sara Ali",
  "Veer Mehta",
  "Tara Roy",
];
export async function seed(db: DB, now = Date.now()) {
  if (
    (await db.select().from(settings).where(eq(settings.key, "seeded"))).length
  )
    return;
  const people: (typeof users.$inferInsert)[] = names.map((name, i) => ({
    name,
    id: "sample" + i,
    email: name.toLowerCase().replace(" ", ".") + "@example.test",
  }));
  people.push(
    { name: "Alex Morgan", id: "demo", email: demoAccounts[0].email },
    {
      name: "Lumen Admin",
      id: "admin",
      role: "admin",
      email: demoAccounts[1].email,
    },
  );
  const records: Admission[] = [];
  let state = 48;
  function rand() {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  }
  // The last room stays empty so deletion can be tried without losing any tickets.
  const shows = schedule(rooms.slice(0, -1), now);
  // Populate the next show in every room and distribute other bookings across days.
  const sampled = shows.slice(0, 12);
  for (let i = 0; i < 19; i++)
    sampled.push(shows[12 + Math.floor(((shows.length - 12) * i) / 19)]);
  for (const show of sampled) {
    const labels = allSeats(show.hall);
    const target = Math.round((0.11 + 0.24 * rand()) * labels.length);
    for (let n = 0; n < target;) {
      const idx = Math.floor(rand() * labels.length);
      const seats = labels.splice(
        idx,
        Math.min(1 + Math.floor(rand() * 3), target - n),
      );
      const userId = "sample" + Math.floor(rand() * names.length);
      const bookedAt = now - Math.floor((rand() * 36 + 0.1) * 3600000);
      const bookingId =
        "S" +
        (records.length + 10000).toString(16).toUpperCase() +
        "-" +
        Math.floor(rand() * 10000);
      for (const seat of seats)
        records.push({
          seat,
          hallId: show.hall.id,
          movieId: show.movieId,
          category: null,
          start: show.start,
          price: show.hall.price,
          userId,
          bookedAt,
          bookingId,
        });
      n += seats.length;
    }
  }
  const batch: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    db.insert(users).values(people).onConflictDoNothing(),
    db.insert(halls).values(rooms).onConflictDoNothing(),
  ];
  for (let i = 0; i < records.length; i += 12)
    batch.push(
      db
        .insert(admissions)
        .values(records.slice(i, i + 12))
        .onConflictDoNothing(),
    );
  batch.push(
    db
      .insert(settings)
      .values({ key: "seeded", value: String(now) })
      .onConflictDoNothing(),
  );
  await db.batch(batch);
}
