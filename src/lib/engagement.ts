import { filmById, type Ticket } from "./catalog";
export const topics = [
  "Seats",
  "Sound",
  "Service",
  "Cleanliness",
  "Show",
] as const;
export const memberCode = "@MEMBER";
export const giftLabel = (code: string) =>
  code === memberCode
    ? "Member rate"
    : code.startsWith("G.")
      ? "Gift voucher"
      : code;
const stamp = (ms: number) =>
  new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
const escapeText = (s: string) =>
  s
    .replaceAll("\\", "\\\\")
    .replace(/[\r\n]+/g, "\\n")
    .replace(/[,;]/g, (m) => "\\" + m);
function fold(line: string) {
  const utf8 = new TextEncoder();
  let size = 0,
    out = "";
  for (const c of line) {
    const n = utf8.encode(c).length;
    if (size + n > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += c;
    size += n;
  }
  return out;
}
// Calendar imports contain the public show details only. No QR or booking credentials.
export function calendar(t: Ticket) {
  if (t.cancelledAt || !t.ends || t.start <= Date.now()) return "";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lumen//Shows//EN",
    "BEGIN:VEVENT",
    "UID:" + crypto.randomUUID() + "@lumen.invalid",
    "DTSTAMP:" + stamp(Date.now()),
    "DTSTART:" + stamp(t.start),
    "DTEND:" + stamp(t.ends),
    "SUMMARY:" + escapeText((t.film ?? filmById(t.movieId)).title),
    "LOCATION:" +
      escapeText(
        [t.venue?.name, t.hall.name, t.venue?.city].filter(Boolean).join(", "),
      ),
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    "DESCRIPTION:Your show starts in an hour",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
