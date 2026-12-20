import type { Plan } from "./seatPlan";

export type Mark = { x: number; y: number };
export type Edge = "Top" | "Right" | "Bottom" | "Left";
type Blob = Mark & { w: number; h: number; n: number };
const distance = (a: Mark, b: Mark) => Math.hypot(a.x - b.x, a.y - b.y);
const median = (a: number[]) =>
  a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mean = (a: Mark[]) => a.reduce((s, v) => s + v.y, 0) / a.length;

// Find both solid symbols and the enclosed spaces within outlined chairs.
// Perimeter areas, tiny lettering and long dimension lines aren't seat candidates.
function blobs(
  gray: Uint8Array,
  w: number,
  h: number,
  threshold: number,
  light: boolean,
) {
  const mask = gray.map((v) => +(light ? v > threshold : v <= threshold)),
    q = new Int32Array(w * h),
    result: Blob[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let l = w,
      r = 0,
      t = h,
      b = 0,
      n = 1;
    q[0] = i;
    mask[i] = 0;
    for (let k = 0; k < n; k++) {
      let a = q[k],
        x = a % w,
        y = (a / w) | 0;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
      for (const j of [a - 1, a + 1, a - w, a + w])
        if (mask[j]) {
          mask[j] = 0;
          q[n++] = j;
        }
    }
    const width = r - l + 1,
      height = b - t + 1;
    if (
      n >= 10 &&
      l > 0 &&
      t > 0 &&
      r < w - 1 &&
      b < h - 1 &&
      width >= 4 &&
      height >= 4 &&
      width < w * 0.22 &&
      height < h * 0.26 &&
      width / height >= 0.57 &&
      width / height <= 1.8
    )
      result.push({ x: (l + r) / 2, y: (t + b) / 2, w: width, h: height, n });
    if (result.length > 3500) return [];
  }
  return result;
}

export function detect(
  gray: Uint8Array,
  w: number,
  h: number,
  threshold = 226,
) {
  if (gray.length !== w * h || w * h > 2400000)
    throw Error("Use a smaller diagram.");
  let score = 0,
    marks: Mark[] = [],
    pitch = 0;
  for (const light of [true, false]) {
    const items = blobs(gray, w, h, threshold, light);
    const bins = new Map<string, Blob[]>();
    for (const a of items) {
      const k = a.w + "x" + a.h;
      if (!bins.has(k)) bins.set(k, []);
      bins.get(k)!.push(a);
    }
    for (const bin of [...bins.values()]
      .sort((a, b) => b.length - a.length)
      .slice(0, 10)) {
      const a = bin[0],
        area = median(bin.map((v) => v.n));
      const candidates = items.filter(
        (b) =>
          Math.abs(b.w - a.w) <= Math.ceil(a.w * 0.15) &&
          Math.abs(b.h - a.h) <= Math.ceil(a.h * 0.21) &&
          b.n >= area * 0.65 &&
          b.n <= area * 1.4,
      );
      if (candidates.length < 6 || candidates.length > 950) continue;
      // Horizontal neighbours estimate chair pitch independently of row spacing.
      const neighbours = candidates.map((p) =>
        Math.min(
          Infinity,
          ...candidates
            .filter(
              (q) =>
                Math.abs(q.x - p.x) >= a.w * 0.87 &&
                Math.abs(q.y - p.y) <= Math.abs(q.x - p.x) * 0.46,
            )
            .map((q) => distance(p, q)),
        ),
      );
      const gaps = neighbours.filter((n) => n < a.w * 3);
      if (gaps.length < 6) continue;
      const step = median(gaps);
      const regular = candidates.filter(
        (p, i) => Math.abs(neighbours[i] - step) < step * 0.135,
      );
      const strength = regular.length * Math.sqrt(a.w * a.h);
      if (strength > score && regular.length >= 6) {
        score = strength;
        marks = regular;
        pitch = step;
      }
    }
  }
  return { marks: marks.map(({ x, y }) => ({ x, y })), pitch };
}
export function orient(p: Mark, edge: Edge): Mark {
  switch (edge) {
    case "Top":
      return p;
    case "Bottom":
      return { x: -p.x, y: -p.y };
    case "Left":
      return { x: -p.y, y: p.x };
    case "Right":
      return { x: p.y, y: -p.x };
  }
}

// Trace short runs first so a sloping bank is not split across several rows.
// Align distinct banks on their front edges, preserving the real coordinates.
export function makePlan(marks: Mark[], pitch: number, edge: Edge): Plan {
  if (!marks.length || !pitch) return [];
  const points = marks.map((p) => orient(p, edge)).sort((a, b) => a.x - b.x);
  // Bridge a single omitted chair but keep the gap in the saved positions.
  const runs: Mark[][] = [];
  for (const p of points) {
    let nearest: Mark[] | undefined,
      best = 2.18 * pitch;
    for (const run of runs) {
      const v = run[run.length - 1],
        d = distance(v, p);
      if (
        d < best &&
        p.x > v.x &&
        Math.abs(p.y - v.y) < (d > 1.58 * pitch ? 0.31 : 0.52) * (p.x - v.x)
      ) {
        nearest = run;
        best = d;
      }
    }
    if (nearest) nearest.push(p);
    else runs.push([p]);
  }
  runs.sort((a, b) => mean(a) - mean(b));
  const groups: Mark[][][] = [];
  for (const run of runs) {
    const family = groups.find((group) =>
      group.some(
        (other) =>
          Math.min(other.at(-1)!.x, run.at(-1)!.x) -
            Math.max(other[0].x, run[0].x) >=
          Math.min(run.length, other.length) * pitch * 0.3 - 0.42 * pitch,
      ),
    );
    if (family) family.push(run);
    else groups.push([run]);
  }
  groups.sort((a, b) => b.length - a.length);
  const rows = groups[0].map((run) => [...run]);
  const centres = rows.map(mean);
  const step =
    median(centres.slice(1).map((n, i) => n - centres[i])) || pitch * 1.4;
  for (const group of groups.slice(1)) {
    const continuous = group.every(
      (run, i) =>
        !i || Math.abs(mean(run) - mean(group[i - 1]) - step) < step * 0.42,
    );
    const offset = Math.max(
      0,
      Math.round((mean(group[0]) - centres[0]) / step - 0.12),
    );
    let prev = -1;
    for (const [i, run] of group.entries()) {
      const y = mean(run);
      let r = centres.reduce(
        (best, n, j) =>
          Math.abs(n - y) < Math.abs(centres[best] - y) ? j : best,
        0,
      );
      if (continuous && i + offset < centres.length) r = i + offset;
      if (y < centres[0] - step * 0.7 || y > centres.at(-1)! + step * 0.7) {
        rows.push([...run]);
        continue;
      }
      r = Math.min(rows.length - group.length + i, Math.max(prev + 1, r));
      rows[r].push(...run);
      prev = r;
    }
  }
  const minX = points[0].x,
    minY = Math.min(...points.map((p) => p.y));
  return rows
    .sort((a, b) => mean(a) - mean(b))
    .map((row) =>
      row
        .sort((a, b) => a.x - b.x)
        .map((p) => [
          Math.round(((p.x - minX) * 100) / pitch),
          Math.round(((p.y - minY) * 100) / pitch),
        ]),
    );
}
