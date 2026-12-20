import { slots as times } from "../lib/pricing";
import { films, showId, type Show } from "../lib/catalog";
import type { Hall } from "./schema";
export const day = 86400000;
const ist = 330 * 60 * 1000;
export const midnight = (ms: number) =>
  Math.floor((ms + ist) / day) * day - ist;
// Each room has an immutable rotation. A show is identified by room and UTC epoch.
// The five films have fixed programming slots with at least 30 min for cleaning.
const lineup = [films[2], films[0], films[1], films[3], films[4]];
const slots = times.map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
export function schedule(halls: Hall[], now = Date.now()): Show[] {
  const shows: Show[] = [];
  for (let d = 0; d < 5; d++)
    for (const hall of halls)
      for (const [i, minutes] of slots.entries()) {
        const start = midnight(now) + d * day + minutes * 60000;
        if (start <= now) continue;
        shows.push({
          id: showId(hall.id, start),
          start,
          hall,
          movieId: lineup[(hall.rotation + i) % lineup.length].id,
        });
      }
  return shows.sort((a, b) => a.start - b.start);
}
