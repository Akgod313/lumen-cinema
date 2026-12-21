import type { Result } from "./api";
import { showClock } from "./pricing";
export type Ledger = Result["admin"]["finance"];
export function summary(rows: Ledger) {
  let sales = 0,
    refunds = 0,
    declines = 0,
    exceptions = 0;
  for (const r of rows) {
    if (!r.matched) exceptions++;
    if (r.outcome === "sale") sales += r.amount;
    else if (r.outcome === "refund") refunds += r.amount;
    else declines++;
  }
  return { sales, refunds, net: sales - refunds, declines, exceptions };
}
function cell(value: string) {
  const clean = value.replace(/[\u0000-\u001F\u007F]/g, " ");
  const safe = /^[\s\uFEFF]*[=+@-]/.test(clean) ? "'" + clean : clean;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function csv(rows: Ledger) {
  const header =
    "Date IST,Time IST,Test transaction,Booking,Event,Hall,Method,Type,Attempt INR,Net INR,Reconciliation";
  return [
    header,
    ...rows.map((r) => {
      const { date, time } = showClock(r.at);
      const signed =
        r.outcome === "decline"
          ? 0
          : r.outcome === "refund"
            ? -r.amount
            : r.amount;
      return [
        ...[
          date,
          time,
          r.id,
          r.bookingId ?? "",
          r.title,
          r.hall,
          r.method,
          r.outcome,
        ].map(cell),
        r.amount,
        signed,
        r.matched ? "Matched" : "Review",
      ].join(",");
    }),
  ].join("\r\n");
}
