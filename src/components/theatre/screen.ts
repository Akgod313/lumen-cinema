import { Vector3, type PerspectiveCamera } from "three";
import type { Room } from "./layout";
type Vertex = { p: Vector3; u: number; v: number };
type Pixel = { x: number; y: number; u: number; v: number };

// Clip geometry and its texture coordinates together. Without this step the
// picture vanishes as soon as one corner crosses behind a seated viewer.
function clip(input: Vertex[], near: number) {
  const out: Vertex[] = [];
  let a = input[input.length - 1];
  for (const b of input) {
    if (a.p.z <= -near !== b.p.z <= -near) {
      const k = (-near - a.p.z) / (b.p.z - a.p.z);
      out.push({
        p: a.p.clone().lerp(b.p, k),
        u: a.u + (b.u - a.u) * k,
        v: a.v + (b.v - a.v) * k,
      });
    }
    if (b.p.z <= -near) out.push(b);
    a = b;
  }
  return out;
}
export function drawPicture(
  ctx: CanvasRenderingContext2D,
  camera: PerspectiveCamera,
  room: Room,
  image: HTMLImageElement | HTMLCanvasElement,
  w: number,
  h: number,
  steps: number,
) {
  const focal = (h / 2) * camera.projectionMatrix.elements[5];
  const { screen, screenH, bottom } = room;
  const ratio = Math.max(screen / image.width, screenH / image.height);
  const vw = screen / ratio,
    vh = screenH / ratio;
  function vertex(i: number, j: number): Vertex {
    return {
      p: new Vector3(
        (i - 0.5) * screen,
        bottom + (1 - j) * screenH,
        0,
      ).applyMatrix4(camera.matrixWorldInverse),
      u: (image.width - vw) / 2 + i * vw,
      v: (image.height - vh) / 2 + j * vh,
    };
  }
  function project({ p, u, v }: Vertex): Pixel {
    return {
      x: w / 2 - (p.x * focal) / p.z,
      y: h / 2 + (p.y * focal) / p.z,
      u,
      v,
    };
  }
  const face = clip(
    [vertex(0, 0), vertex(1, 0), vertex(1, 1), vertex(0, 1)],
    camera.near,
  ).map(project);
  const off = (points: Pixel[]) =>
    points.every((p) => p.x < 0) ||
    points.every((p) => p.x > w) ||
    points.every((p) => p.y < 0) ||
    points.every((p) => p.y > h);
  if (face.length < 3 || off(face)) return;
  ctx.save();
  ctx.beginPath();
  face.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.closePath();
  ctx.clip();
  // The affine map for each triangle is defined by three corresponding
  // texture and canvas positions. Slight overlap prevents subpixel seams.
  function paint(a: Pixel, b: Pixel, c: Pixel) {
    const du = b.u - a.u,
      dv = b.v - a.v,
      eu = c.u - a.u,
      ev = c.v - a.v;
    const det = du * ev - dv * eu;
    if (Math.abs(det) < 0.0001) return;
    const x1 = b.x - a.x,
      y1 = b.y - a.y,
      x2 = c.x - a.x,
      y2 = c.y - a.y;
    const xx = (x1 * ev - x2 * dv) / det,
      xy = (y1 * ev - y2 * dv) / det,
      yx = (x2 * du - x1 * eu) / det,
      yy = (y2 * du - y1 * eu) / det;
    const cx = (a.x + b.x + c.x) / 3,
      cy = (a.y + b.y + c.y) / 3;
    const scale =
      1 +
      Math.min(
        0.38,
        3.6 / Math.max(1, Math.min(Math.hypot(x1, y1), Math.hypot(x2, y2))),
      );
    ctx.save();
    ctx.beginPath();
    for (const p of [a, b, c])
      ctx.lineTo(cx + (p.x - cx) * scale, cy + (p.y - cy) * scale);
    ctx.closePath();
    ctx.clip();
    ctx.transform(
      xx,
      xy,
      yx,
      yy,
      a.x - a.u * xx - a.v * yx,
      a.y - a.u * xy - a.v * yy,
    );
    const u = Math.min(a.u, b.u, c.u) - 5,
      v = Math.min(a.v, b.v, c.v) - 5;
    const sw = Math.max(a.u, b.u, c.u) - u + 5,
      sh = Math.max(a.v, b.v, c.v) - v + 5;
    ctx.drawImage(image, u, v, sw, sh, u, v, sw, sh);
    ctx.restore();
  }
  const grid = Array.from({ length: steps + 1 }, (_, i) =>
    Array.from({ length: steps + 1 }, (_, j) => vertex(i / steps, j / steps)),
  );
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < steps; j++) {
      const pts = clip(
        [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]],
        camera.near,
      ).map(project);
      if (pts.length < 3 || off(pts)) continue;
      for (let n = 2; n < pts.length; n++) paint(pts[0], pts[n - 1], pts[n]);
    }
  ctx.restore();
}
