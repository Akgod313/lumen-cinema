// Each pair is a seat centre in hundredths of the typical chair spacing.
// Rows go from the screen to the rear, seats from left to right facing the screen.
export type Plan = [number, number][][];
type Shape = { rows: number; cols: number; layout?: Plan | null };
export const capacity = (h: Shape) =>
  h.layout?.reduce((n, row) => n + row.length, 0) ?? h.rows * h.cols;
export function planSize(layout: Plan) {
  const points = layout.flat();
  return {
    rows: layout.length,
    cols: Math.max(0, ...layout.map((row) => row.length)),
    width: Math.max(0, ...points.map((p) => p[0])) / 100,
    height: Math.max(0, ...points.map((p) => p[1])) / 100,
  };
}
export function planError(h: Shape) {
  const p = h.layout;
  if (!p)
    return h.cols > 20 ? "Standard halls support up to 20 seats per row." : "";
  if (
    p.length < 3 ||
    p.length > 14 ||
    p.length !== h.rows ||
    p.some((row) => !row.length)
  )
    return "Use 3–14 non-empty rows.";
  const { cols, width, height } = planSize(p);
  if (cols !== h.cols || cols < 4 || cols > 40)
    return "The widest row must have 4–40 seats.";
  if (width > 60 || height > 40)
    return "The plan is too spread out. Remove stray marks or increase the seat spacing.";
  const placed: [number, number][] = [];
  let lastY = -1;
  for (const row of p) {
    const meanY = row.reduce((n, v) => n + v[1], 0) / row.length;
    if (meanY <= lastY) return "Check row order from the screen to the back.";
    lastY = meanY;
    for (const [c, [x, y]] of row.entries()) {
      if (c && x <= row[c - 1][0])
        return "Seats in each row should run left to right.";
      if (placed.some(([a, b]) => Math.hypot(a - x, b - y) < 82))
        return "Two seats overlap. Remove a duplicate or reduce the seat spacing.";
      placed.push([x, y]);
    }
  }
  return "";
}
export function seatSlope(row: Plan[number], c: number) {
  const here = row[c],
    near = row.filter(
      ([x, y]) => Math.abs(x - here[0]) < 225 && Math.abs(y - here[1]) < 95,
    );
  const [x, y] = near[0],
    [u, v] = near[near.length - 1];
  return Math.abs(u - x) > 50 ? Math.atan2(v - y, u - x) : 0;
}
