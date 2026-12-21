export const reservedNames = [
  "lumen",
  "admin",
  "business",
  "login",
  "support",
  "help",
  "security",
  "api",
];
export const tones = {
  Mint: "#4dffbc",
  Honey: "#ffd28c",
  Rose: "#ffacc9",
  Iris: "#c2acff",
  Sky: "#92daff",
  Pear: "#c5eb83",
};
export const looks = ["Classic", "Marquee", "Minimal"] as const;
export const deadlines = [0, 30, 60, 120, 1440, -1] as const;
export type Brand = {
  logo: string;
  tone: keyof typeof tones;
  headline: string;
  look: (typeof looks)[number];
  note: string;
  cutoff: number;
  club?: boolean;
};
export type Offer = { code: string; percent: number; through: string };
export type Terms = {
  until: number;
  promo?: string;
  discount?: number;
  brand?: Brand;
};
export const standard: Brand = {
  tone: "Mint",
  logo: "",
  headline: "",
  look: "Classic",
  note: "",
  cutoff: 0,
};
export function policy(cutoff: number) {
  if (cutoff === -1) return "Final sale · No self-service cancellations";
  if (!cutoff) return "Cancel before showtime";
  return (
    "Cancel at least " +
    (cutoff === 30
      ? "30 minutes"
      : cutoff === 60
        ? "1 hour"
        : cutoff / 60 + " hours") +
    " before showtime"
  );
}
export const deadline = (start: number, cutoff: number) =>
  cutoff === -1 ? 0 : start - cutoff * 60000;
export function afterDiscount(price: number, percent: number) {
  return Math.max(1, Math.round((price * (100 - percent)) / 100));
}
export function venuePath(id: string, slug?: string | null) {
  return slug
    ? "/?venue=" + encodeURIComponent(slug)
    : id === "lumen"
      ? "/"
      : "/?company=" + encodeURIComponent(id);
}
export function tint(brand?: Brand | null) {
  const accent = tones[brand?.tone ?? "Mint"];
  return {
    "--color-accent-mint": accent,
    "--mint-hover": "color-mix(in srgb, " + accent + " 90%, white)",
  } as import("react").CSSProperties;
}
