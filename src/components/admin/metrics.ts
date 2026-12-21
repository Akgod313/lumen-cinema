import { capacity } from "../../lib/seatPlan";
import type { Result } from "@/lib/api";
import { date, showId } from "@/lib/catalog";

export type OverviewData = Result["admin"]["overview"];
const totals = () => ({
  shows: 0,
  capacity: 0,
  sold: 0,
  bookings: 0,
  revenue: 0,
});
export const occupancy = ({ sold, capacity }: ReturnType<typeof totals>) =>
  capacity ? Math.round((sold * 1000) / capacity) / 10 : 0;

export function programmeMetrics({
  rooms,
  upcoming,
  results,
}: Pick<OverviewData, "rooms" | "upcoming" | "results">) {
  const sales = new Map(
    results.map((row) => [showId(row.hallId, row.start), row]),
  );
  const overall = totals();
  const halls = new Map(rooms.map((room) => [room.id, totals()]));
  const movies = new Map<string, ReturnType<typeof totals>>();
  const days = new Map<string, number>();
  // Start with the schedule so empty shows count toward capacity and history stays separate.
  for (const show of upcoming) {
    const sale = sales.get(show.id);
    const movie = movies.get(show.movieId) ?? totals();
    movies.set(show.movieId, movie);
    for (const target of [overall, halls.get(show.hall.id)!, movie]) {
      target.shows++;
      target.capacity += capacity(show.hall);
      target.sold += sale?.count ?? 0;
      target.bookings += sale?.bookings ?? 0;
      target.revenue += sale?.revenue ?? 0;
    }
    const day = date(show.start);
    days.set(day, (days.get(day) ?? 0) + (sale?.revenue ?? 0));
  }
  return {
    overall,
    halls,
    days,
    seats: rooms.reduce((n, h) => n + capacity(h), 0),
    movies: [...movies].sort((a, b) => b[1].revenue - a[1].revenue),
  };
}
