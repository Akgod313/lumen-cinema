import type { Hall } from "../server/schema";
import { allSeats, money } from "./catalog";
export const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
export const slots = ["09:00", "12:35", "16:10", "19:45", "23:20"] as const;
export type Rate = { target: string; day: string; time: string; price: number };
export type Pricing = { version: number; rules: Rate[] };
export type Prices = Record<string, number>;
export function showClock(start: number) {
  const local = new Date(start + 330 * 60000),
    iso = local.toISOString();
  return {
    date: iso.slice(0, 10),
    day: weekdays[local.getUTCDay()],
    time: iso.slice(11, 16),
  };
}
export const rateKey = ({ target, day, time }: Rate) =>
  [target, day, time].join("/");
export function priceList(hall: Hall, start: number): Prices {
  const clock = showClock(start);
  const applicable = new Map<string, { rank: number; price: number }>();
  for (const { day, time, target, price } of hall.pricing?.rules ?? []) {
    if (time !== "*" && time !== clock.time) continue;
    const dayRank =
      day === clock.date ? 4 : day === clock.day ? 2 : day === "*" ? 0 : -1;
    if (dayRank < 0) continue;
    const rank = dayRank + Number(time !== "*");
    if (rank > (applicable.get(target)?.rank ?? -1))
      applicable.set(target, { rank, price });
  }
  const base = applicable.get("*")?.price ?? hall.price;
  return Object.fromEntries(
    allSeats(hall).map((id) => [
      id,
      applicable.get(id)?.price ?? applicable.get(id[0])?.price ?? base,
    ]),
  );
}
export function priceRange(prices: Prices) {
  const values = Object.values(prices),
    min = Math.min(...values),
    max = Math.max(...values);
  return min === max ? money(min) : money(min) + "–" + money(max);
}
export function cost(prices: Prices, ids: string[]) {
  return ids.reduce((sum, id) => sum + prices[id], 0);
}
export function ruleError(
  hall: Hall,
  rules: Rate[],
  customTimes: string[] = [],
) {
  const available = new Set(allSeats(hall)),
    seen = new Set<string>();
  for (const rule of rules) {
    const { target, day, time } = rule;
    if (
      target !== "*" &&
      !available.has(target.length === 1 ? target + "1" : target)
    )
      return "Choose a row or seat in this hall.";
    if (day !== "*" && !weekdays.some((d) => d === day)) {
      const date = new Date(day + "T00:00:00Z");
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== day
      )
        return "Choose a valid date.";
    }
    if (
      time !== "*" &&
      !slots.some((t) => t === time) &&
      !customTimes.includes(time) &&
      !hall.pricing?.rules.some((r) => r.time === time)
    )
      return "Choose a scheduled time.";
    if (day === "*" && time === "*" && target === "*")
      return "Change the hall default for a price that applies to every seat and show.";
    const key = rateKey(rule);
    if (seen.has(key)) return "Keep only one price per seat, day and time.";
    seen.add(key);
  }
  return "";
}
