import { displayContact } from "../../lib/contact";
import type { Result } from "@/lib/api";
type Entry = Pick<
  Result["admin"]["breakdown"][number],
  "seat" | "name" | "email" | "bookingId"
>;

export function matchesBooking(input: string) {
  const term = input.trim().toLowerCase();
  // References can contain the same substring as a valid seat, even on a different row.
  if (/^[a-n](?:[1-9]|1[0-9]|20)$/.test(term)) {
    return (row: Entry) => row.seat.toLowerCase() === term;
  }
  return (row: Entry) =>
    [row.name, displayContact(row.email), row.seat, row.bookingId].some(
      (value) => value.toLowerCase().includes(term),
    );
}
