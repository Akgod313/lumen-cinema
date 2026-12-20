import { seatMaterial } from "./materials";
import { SeatPicker } from "./picking";
import { drawPicture } from "./screen";
import { Vector3 } from "three";
import { rowName } from "@/lib/catalog";
import type { Room, Seat } from "./layout";
import { SeatCamera } from "./camera";
type V = [number, number, number];
type Point = { x: number; y: number };
type Surface = string | CanvasGradient;

const near = 0.05;

// A small canvas rasterizer for Three.js world geometry. No WebGL context or GPU
// is needed. The same perspective camera drives hit areas and the rendered scene.
export class TheatreScene {
  rig: SeatCamera;
  booked = new Set<string>();
  selected = new Set<string>();
  private hovered = "";
  private lifts = new Map<string, number>();
  get hover() {
    return this.hovered;
  }
  set hover(id: string) {
    if (id === this.hovered) return;
    this.hovered = id;
    if (id) this.lifts.set(id, 0);
  }
  image = new Image();
  private art?: HTMLCanvasElement;
  private raf = 0;
  private last = 0;
  private w = 0;
  private h = 0;
  private focal = 0;
  private moving = false;
  private picker: SeatPicker;
  private ctx: CanvasRenderingContext2D;
  private reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  constructor(
    private canvas: HTMLCanvasElement,
    readonly room: Room,
    art: string,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.rig = new SeatCamera(room);
    this.picker = new SeatPicker(room);
    this.image.onload = () => {
      const source = this.image;
      // Present portrait art as a widescreen title card for non-featured films.
      if (source.width < source.height) {
        const panel = document.createElement("canvas");
        panel.width = 1200;
        panel.height = 580;
        const ctx = panel.getContext("2d")!;
        ctx.fillStyle = "#08090c";
        ctx.fillRect(0, 0, panel.width, panel.height);
        ctx.filter = "blur(20px) brightness(45%)";
        ctx.drawImage(source, -60, -750, 1320, 2040);
        ctx.filter = "none";
        ctx.drawImage(source, 420, 11, 360, 558);
        this.art = panel;
      }
      this.invalidate();
    };
    this.image.src = art;
    this.resize();
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.image.onload = null;
  }
  resize() {
    const scale = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, this.canvas.clientWidth);
    this.h = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = this.w * scale;
    this.canvas.height = this.h * scale;
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.rig.resize(this.w / this.h);
    this.invalidate();
  }
  focus(id: string | null) {
    this.hover = "";
    this.canvas.style.cursor = "grab";
    this.rig.select(
      this.room.seats.find((s) => s.id === id),
      this.reduce,
    );
    this.invalidate();
  }
  hit(x: number, y: number) {
    if (this.rig.seat || this.moving) return;
    return this.picker.pick(
      this.rig.camera,
      (x / this.w) * 2 - 1,
      1 - (y / this.h) * 2,
    );
  }
  turn(degrees: number) {
    this.rig.turn(degrees, this.reduce);
    this.invalidate();
  }
  invalidate() {
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }
  private frame = (now: number) => {
    this.raf = 0;
    const delta = Math.max(0, Math.min(0.12, (now - this.last) / 1000));
    const moving = (this.moving = this.rig.update(delta));
    let lifting = false;
    for (const [id, value] of this.lifts) {
      const target = this.hovered === id && !this.booked.has(id) ? 1 : 0;
      const step = this.reduce ? 1 : delta / 0.16;
      const next =
        value +
        Math.sign(target - value) * Math.min(step, Math.abs(target - value));
      if (next === 0 && !target) this.lifts.delete(id);
      else this.lifts.set(id, next);
      if (next !== target) lifting = true;
    }
    this.last = now;
    this.focal = (this.h / 2) * this.rig.camera.projectionMatrix.elements[5];
    this.draw();
    if (moving || lifting) this.raf = requestAnimationFrame(this.frame);
  };
  private world(x: number, y: number, z: number) {
    return new Vector3(x, y, z).applyMatrix4(
      this.rig.camera.matrixWorldInverse,
    );
  }
  private project(p: Vector3): Point {
    return {
      x: this.w / 2 - (p.x * this.focal) / p.z,
      y: this.h / 2 + (p.y * this.focal) / p.z,
    };
  }
  private point(x: number, y: number, z: number) {
    return this.project(this.world(x, y, z));
  }
  // Clip walls, platforms and seats against the camera before perspective divide.
  private poly(corners: V[], color: Surface, corner = 0) {
    const path = corners.map((p) => this.world(...p)),
      visible: Point[] = [];
    let prev = path[path.length - 1];
    for (const p of path) {
      if (prev.z < -near !== p.z < -near)
        visible.push(
          this.project(prev.clone().lerp(p, (-near - prev.z) / (p.z - prev.z))),
        );
      if (p.z < -near) visible.push(this.project(p));
      prev = p;
    }
    if (visible.length < 3) return;
    const c = this.ctx;
    c.beginPath();
    if (corner) {
      const start = visible[0],
        end = visible[visible.length - 1];
      c.moveTo((start.x + end.x) / 2, (start.y + end.y) / 2);
      visible.forEach((p, i) => {
        const last = visible[(i + visible.length - 1) % visible.length],
          next = visible[(i + 1) % visible.length];
        const along = (q: Point) => {
          const t = Math.min(
            0.45,
            corner / (Math.hypot(q.x - p.x, q.y - p.y) || 1),
          );
          return [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t] as const;
        };
        c.lineTo(...along(last));
        c.quadraticCurveTo(p.x, p.y, ...along(next));
      });
    } else visible.forEach((p) => c.lineTo(p.x, p.y));
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  private vertical(a: Point, b: Point, top: string, bottom: string) {
    if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return bottom;
    const g = this.ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    return g;
  }
  // Cut away walls on the near side of the overview. The seated camera
  // remains inside all four walls and includes the ceiling and rear booth.
  private draw() {
    const c = this.ctx,
      r = this.room,
      from = this.rig.camera.position;
    const x = r.width / 2,
      end = r.back + 2.45,
      top = (r.rows - 1) * r.rise;
    const roof = Math.max(r.bottom + r.screenH + 2.25, top + 4.25, 6.8);
    const seated = !!this.rig.seat;
    c.fillStyle = "#0E0E10";
    c.fillRect(0, 0, this.w, this.h);
    // Architectural surfaces occupy disjoint planes when viewed from inside.
    if (seated && from.y < roof) {
      this.poly(
        [
          [-x, roof, 0],
          [x, roof, 0],
          [x, roof, end],
          [-x, roof, end],
        ],
        "#0b0e17",
      );
      for (let z = 1.5; z < end; z += 2.8) {
        this.poly(
          [
            [-x, roof, z],
            [x, roof, z],
            [x, roof, z + 0.12],
            [-x, roof, z + 0.12],
          ],
          "#1c1f2c",
        );
        for (let u = -x + 1; u < x; u += 2.25) {
          this.poly(
            [
              [u, roof, z],
              [u + 0.09, roof, z],
              [u + 0.09, roof, z + 0.09],
              [u, roof, z + 0.09],
            ],
            "#818dac",
          );
        }
      }
    }
    for (const side of [-x, x]) {
      if (side * from.x >= x * x) continue;
      const count = Math.ceil(end / 1.75);
      for (let i = 0; i < count; i++) {
        const z = (end * i) / count,
          to = (end * (i + 1)) / count;
        const base = Math.min(
          top,
          Math.max(0, ((z - r.front) * r.rise) / r.depth),
        );
        const height = seated ? roof : Math.max(base + 1.2, roof - z * 0.7);
        const panel = (
          a: number,
          b: number,
          lower: number,
          upper: number,
          color: Surface,
        ) =>
          this.poly(
            [
              [side, lower, a],
              [side, upper, a],
              [side, upper, b],
              [side, lower, b],
            ],
            color,
          );
        panel(z, to, 0, height, i % 2 ? "#242427" : "#1C1C20");
        panel(z, z + 0.055, 0, height, "#0a0c14");
        panel(z + 0.06, z + 0.14, base + 0.1, height - 0.09, "#444448");
        c.shadowColor = "#D9D9D9";
        c.shadowBlur = seated ? 12 : 6;
        panel(z + 0.076, z + 0.106, base + 0.12, height - 0.11, "#D9D9D9");
        c.shadowBlur = 0;
        if (seated) {
          panel(z + 0.15, to - 0.05, base + 0.35, base + 0.38, "#383745");
          panel(z + 0.15, to - 0.05, height - 0.35, height - 0.33, "#565769");
        }
      }
    }
    if (from.z < end && (seated || from.z < r.front)) {
      this.rear(x, end, top, seated ? roof : top + 3.35);
    }
    if (from.z > 0.005) {
      this.poly(
        [
          [-x, 0, 0],
          [-x, roof, 0],
          [x, roof, 0],
          [x, 0, 0],
        ],
        "#161619",
      );
      this.screen();
    }
    this.poly(
      [
        [-x, 0, 0],
        [x, 0, 0],
        [x, 0, end],
        [-x, 0, end],
      ],
      !seated && from.z > r.front
        ? this.vertical(
            this.point(0, 0, 0),
            this.point(0, 0, r.front),
            "#323237",
            "#161619",
          )
        : "#161619",
    );
    if (!seated && from.z < 0.005) {
      const edge = r.screen / 2;
      this.poly(
        [
          [-edge, 0.02, 0.12],
          [edge, 0.02, 0.12],
          [edge, 0.02, 0.27],
          [-edge, 0.02, 0.27],
        ],
        "#c4ccda",
      );
      this.text("S C R E E N", [0, 0.035, 0.85], "#e7eaf2", 0.37);
    }
    if (r.custom) {
      // A continuous rake keeps staggered and fanned seating on the floor.
      this.poly(
        [
          [-x, 0, r.front],
          [x, 0, r.front],
          [x, top, r.back],
          [-x, top, r.back],
        ],
        "#222226",
      );
      this.poly(
        [
          [-x, top, r.back],
          [x, top, r.back],
          [x, top, end],
          [-x, top, end],
        ],
        "#222226",
      );
      if (!seated)
        for (let i = 0; i < r.rows; i++) {
          const row = r.seats.filter((s) => s.r === i);
          for (const sign of [-1, 1]) {
            const edge = sign === -1 ? row[0] : row[row.length - 1];
            if (sign * from.x >= -x)
              this.text(
                rowName(i),
                [sign * (r.span / 2 + 0.65), edge.y + 0.24, edge.z],
                "#D9D9D9",
                0.41,
              );
          }
        }
    } else {
      const tiers = Array.from({ length: r.rows }, (_, i) => i);
      if (from.z > r.back) tiers.reverse();
      for (const i of tiers) {
        const y = i * r.rise,
          z = r.front + i * r.depth;
        const z0 = z - r.depth / 2,
          z1 = i === r.rows - 1 ? end : z + r.depth / 2;
        if (from.z < z0 && i > 0)
          this.poly(
            [
              [-x, y - r.rise, z0],
              [-x, y, z0],
              [x, y, z0],
              [x, y - r.rise, z0],
            ],
            "#101119",
          );
        for (const u of [-x, x]) {
          if (u * from.x > x * x)
            this.poly(
              [
                [u, 0, z0],
                [u, y, z0],
                [u, y, z1],
                [u, 0, z1],
              ],
              "#0d0e17",
            );
        }
        this.poly(
          [
            [-x, y, z0],
            [x, y, z0],
            [x, y, z1],
            [-x, y, z1],
          ],
          i % 2 ? "#222226" : "#1F1F24",
        );
        for (const u of r.lights) {
          this.poly(
            [
              [u - 0.48, y, z0],
              [u + 0.48, y, z0],
              [u + 0.48, y, z1],
              [u - 0.48, y, z1],
            ],
            "#303038",
          );
          for (const step of [z0, z])
            this.poly(
              [
                [u - 0.38, y, step],
                [u + 0.38, y, step],
                [u + 0.38, y, step + 0.03],
                [u - 0.38, y, step + 0.03],
              ],
              "#A1A1A6",
            );
        }
        if (!seated)
          for (const sign of [-1, 1]) {
            if (sign * from.x < -x) continue;
            this.text(
              rowName(i),
              [sign * (r.span / 2 + 0.65), y + 0.24, z],
              "#e2e6ef",
              0.41,
            );
          }
      }
    }
    // Depth follows the current view direction, not row number. All rows
    // are available in every direction, even when looking over a shoulder.
    const chairs = r.seats
      .filter((s) => s !== this.rig.seat)
      .map((seat) => ({
        seat,
        depth: -this.world(seat.x, seat.y + 0.65, seat.z).z,
      }))
      .filter((s) => s.depth > 0.14)
      .sort((a, b) => b.depth - a.depth);
    for (const { seat } of chairs) this.chair(seat);
  }
  private rear(x: number, z: number, floor: number, roof: number) {
    const panel = (
      u: number,
      y: number,
      w: number,
      h: number,
      fill: Surface,
    ) => {
      this.poly(
        [
          [u - w / 2, y, z],
          [u - w / 2, y + h, z],
          [u + w / 2, y + h, z],
          [u + w / 2, y, z],
        ],
        fill,
      );
    };
    panel(0, 0, 2 * x, roof, "#161619");
    for (let i = -x + 0.25; i < x; i += 0.38)
      panel(i, floor, 0.14, roof - floor, "#2A2A30");
    panel(0, roof - 0.22, x * 2, 0.045, "#ad8056");
    for (const u of [-x + 1.28, x - 1.28]) {
      panel(u, floor, 1.56, 2.36, "#393e50");
      panel(u, floor, 1.43, 2.29, "#0d1019");
      panel(u, floor, 0.038, 2.25, "#444757");
      panel(u, floor + 0.91, 1.21, 0.055, "#6b6e78");
      this.ctx.shadowColor = "#60ffbf";
      this.ctx.shadowBlur = 8;
      panel(u, floor + 2.5, 0.8, 0.28, "#236752");
      this.ctx.shadowBlur = 0;
      this.text("EXIT", [u, floor + 2.64, z], "#d9ffdd", 0.17);
    }
    const booth = floor + 2.26;
    panel(0, booth - 0.08, 2.9, 0.84, "#383e50");
    panel(0, booth, 2.74, 0.68, "#06070c");
    for (const u of [-0.54, 0.54]) panel(u, booth, 0.07, 0.68, "#35384b");
    this.ctx.shadowBlur = 18;
    this.ctx.shadowColor = "#a0cbff";
    panel(0, booth + 0.23, 0.28, 0.22, "#cde7ff");
    this.ctx.shadowBlur = 0;
    this.text("L U M E N", [0, floor + 1.6, z], "#A1A1A6", 0.31);
  }
  private screen() {
    const r = this.room,
      x = r.screen / 2,
      y = r.bottom,
      h = r.screenH,
      c = this.ctx;
    const face: V[] = [
      [-x, y + h, 0],
      [x, y + h, 0],
      [x, y, 0],
      [-x, y, 0],
    ];
    c.shadowBlur = 34;
    c.shadowColor = "rgba(255,255,255,.34)";
    this.poly(face, "#D9D9D9");
    c.shadowBlur = 0;
    if (this.image.complete && this.image.naturalWidth) {
      drawPicture(
        c,
        this.rig.camera,
        r,
        this.art || this.image,
        this.w,
        this.h,
        this.moving ? 6 : this.rig.seat ? 13 : 7,
      );
    }
    if (!this.rig.seat && this.rig.camera.position.z > r.front)
      this.text("S C R E E N", [0, y - 0.51, 0], "#e8eaf0", 0.36);
  }
  private text(value: string, coords: V, color: string, size: number) {
    const pos = this.world(...coords);
    if (pos.z > -0.3) return;
    const p = this.project(pos),
      font = Math.min(19, Math.max(8, (size * this.focal) / -pos.z));
    const c = this.ctx;
    c.fillStyle = color;
    c.font = `500 ${font}px JetBrains, monospace`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(value, p.x, p.y);
  }
  private chair(seat: Seat) {
    const { x, z, id } = seat;
    const lift = this.booked.has(id) ? 0 : (this.lifts.get(id) ?? 0);
    const y = seat.y + 0.05 * (1 - (1 - lift) ** 3);
    const eye = this.rig.camera.position;
    const centre = this.world(x, y + 0.65, z);
    const scale = this.focal / -centre.z,
      pos = this.project(centre);
    if (
      pos.x < -scale ||
      pos.x > this.w + scale ||
      pos.y < -scale ||
      pos.y > this.h + scale
    )
      return;
    const booked = this.booked.has(id),
      active = this.selected.has(id),
      hover = this.hover === id && !booked;
    const cos = Math.cos(seat.angle),
      sin = Math.sin(seat.angle);
    const localZ = (eye.z - z) * cos - (eye.x - x) * sin;
    const seated = !!this.rig.seat,
      front = localZ < 0.21,
      right = (eye.x - x) * cos + (eye.z - z) * sin > 0;
    const { high, mid, low, edge, rim } = seatMaterial(
      booked ? "booked" : active ? "selected" : hover ? "hover" : "available",
      this.room.screen,
      x,
      z,
      seated,
    );
    const face = (a: V, b: V, c: V, d: V, paint: Surface, curve = 0) =>
      this.poly(
        [a, b, c, d].map(([u, v, w]) => [
          x + u * cos - w * sin,
          y + v,
          z + u * sin + w * cos,
        ]),
        paint,
        scale * curve,
      );
    // A closed, upholstered box. Select the visible end, side and top from
    // the eye position. The front and back cushions have different profiles.
    const pad = (
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      base: Surface,
      top: Surface,
      side: Surface,
      radius: number,
    ) => {
      const l = cx - w / 2,
        r = cx + w / 2,
        up = cy + h,
        far = cz - d / 2,
        near = cz + d / 2;
      const u = right ? r : l,
        t = localZ < cz ? far : near;
      face(
        [u, cy, far],
        [u, up, far],
        [u, up, near],
        [u, cy, near],
        side,
        radius * 0.34,
      );
      if (eye.y > y + up)
        face(
          [l, up, far],
          [r, up, far],
          [r, up, near],
          [l, up, near],
          top,
          radius * 0.6,
        );
      face([l, up, t], [r, up, t], [r, cy, t], [l, cy, t], base, radius);
    };
    const shade = (top: string, bottom: string) => {
      const a = this.world(x, y + 1.12, z + 0.23),
        b = this.world(x, y + 0.16, z + 0.23);
      return a.z < -0.06 && b.z < -0.06
        ? this.vertical(this.project(a), this.project(b), top, bottom)
        : bottom;
    };
    const back = () => {
      pad(0, 0.16, 0.275, 0.76, 0.93, 0.19, shade(mid, low), high, edge, 0.09);
      pad(0, 1.075, 0.275, 0.746, 0.015, 0.19, rim, rim, edge, 0.01);
      if (front) {
        pad(
          0,
          0.44,
          0.142,
          0.655,
          0.62,
          0.108,
          shade(high, mid),
          high,
          low,
          0.095,
        );
        pad(0, 0.852, 0.076, 0.57, 0.185, 0.055, mid, high, low, 0.064);
      } else {
        pad(
          0,
          0.25,
          0.38,
          0.65,
          0.72,
          0.032,
          shade(high, low),
          mid,
          edge,
          0.07,
        );
        if (seated)
          pad(0, 0.76, 0.403, 0.56, 0.025, 0.02, edge, low, low, 0.012);
      }
    };
    const arm = (sign: number) => {
      pad(sign * 0.39, 0.12, -0.01, 0.088, 0.45, 0.67, edge, low, edge, 0.043);
      pad(sign * 0.39, 0.54, -0.03, 0.12, 0.075, 0.72, low, rim, edge, 0.025);
    };
    face(
      [-0.45, 0.01, -0.45],
      [0.45, 0.01, -0.45],
      [0.45, 0.01, 0.45],
      [-0.45, 0.01, 0.45],
      "#03040ab3",
      0.13,
    );
    pad(0, 0.03, 0.045, 0.47, 0.32, 0.46, "#151822", edge, "#10121b", 0.024);
    if (front) back();
    arm(right ? -1 : 1);
    pad(0, 0.29, -0.112, 0.665, 0.155, 0.631, low, high, edge, 0.066);
    arm(right ? 1 : -1);
    if (!front) back();
    if (!seated && (scale >= 19 || hover || active)) {
      // At a side angle the horizontal cushion has more visible area
      // for a label than the thin edge of the chair back.
      const sideView = Math.abs(eye.x - x) > 1.5 * Math.abs(eye.z - z);
      const labelZ = sideView ? -0.12 : front ? 0.095 : 0.4;
      this.text(
        id,
        [x - labelZ * sin, y + (sideView ? 0.46 : 0.735), z + labelZ * cos],
        booked ? "#D9D9D9" : "#0D0D0F",
        0.294,
      );
    }
  }
}
