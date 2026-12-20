export type ChairState = "available" | "booked" | "selected" | "hover";
// Matte upholstery in the canvas renderer. The edge catches more reflected
// screen light than fabric. The booked material scatters almost all of it.
const fabrics = {
  available: { base: "#D9D9D9", roughness: 0.8, side: "#76767B" },
  booked: { base: "#898989", roughness: 0.95, side: "#353539" },
  selected: { base: "#4DFFBC", roughness: 0.8, side: "#197657" },
  hover: { base: "#FFFFFF", roughness: 0.8, side: "#97979B" },
};

function tint(hex: string, light: number, reflection = 0) {
  const rgb = parseInt(hex.slice(1), 16);
  const channel = (shift: number) =>
    Math.round(Math.min(255, ((rgb >> shift) & 255) * light + reflection));
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}
export function seatMaterial(
  state: ChairState,
  screenWidth: number,
  x: number,
  z: number,
  seated: boolean,
) {
  const { base, roughness, side } = fabrics[state];
  // The screen subtends a smaller angle for distant and off-axis seats.
  const bounce = 1 / (1 + (z * z + x * x) / (screenWidth * screenWidth));
  const exposure = seated
    ? 0.23 + 0.28 * bounce
    : state === "booked"
      ? 0.48 + 0.14 * bounce
      : 0.83 + 0.24 * bounce;
  const rim = (1 - roughness) * bounce * 132;
  return {
    base,
    roughness,
    high: state === "hover" ? base : tint(base, exposure + 0.09, rim),
    mid: seated || state === "booked" ? tint(base, exposure) : base,
    low: tint(base, exposure * 0.78),
    edge: tint(side, exposure),
    rim: state === "selected" ? "#BBFFE6" : tint(side, exposure + 0.25, rim),
  };
}
