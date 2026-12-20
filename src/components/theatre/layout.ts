import { planSize, seatSlope } from "../../lib/seatPlan";
import { Vector3 } from "three";
import type { Hall } from "@/server/schema";
import { aisleAfter, label } from "@/lib/catalog";
export type Seat = {
  id: string;
  x: number;
  y: number;
  z: number;
  r: number;
  c: number;
  angle: number;
};
export function roomGeometry(hall: Hall) {
  const layout = hall.layout;
  const custom = layout ? planSize(layout) : null;
  const aisles = custom ? [] : aisleAfter(hall.cols);
  const pitch = 0.94,
    aisle = 1.14,
    depth = custom
      ? Math.max(1, (custom.height * 1.08) / (hall.rows - 1))
      : 1.33,
    rise = 0.264;
  const span = custom
    ? (custom.width + 1) * 1.08
    : hall.cols * pitch + aisles.length * aisle;
  const width = Math.max(9, span + 3.8);
  const screen = Math.max(
    6.6,
    Math.min(span + 1.5, custom ? 23 : Infinity) *
      (hall.format === "IMAX" ? 0.98 : 0.86),
  );
  const screenH = screen / (hall.format === "IMAX" ? 1.9 : 2.39);
  const bottom = 1.25,
    front = screen * 0.54 + 1.85;
  const back = front + (hall.rows - 1) * depth;
  const seats: Seat[] = [];
  if (layout && custom) {
    layout.forEach((row, r) =>
      row.forEach(([px, py], c) => {
        const z = py * 0.0108;
        seats.push({
          id: label(r, c),
          x: (px / 100 - custom.width / 2) * 1.08,
          y: (z * rise) / depth,
          z: front + z,
          r,
          c,
          angle: seatSlope(row, c),
        });
      }),
    );
  } else
    for (let r = 0; r < hall.rows; r++)
      for (let c = 0; c < hall.cols; c++) {
        const x =
          (c + 0.5) * pitch +
          aisles.filter((j) => j <= c).length * aisle -
          span / 2;
        seats.push({
          id: label(r, c),
          angle: 0,
          x,
          y: r * rise,
          z: front + r * depth,
          r,
          c,
        });
      }
  const lights = aisles.map(
    (c, i) => c * pitch + i * aisle + aisle / 2 - span / 2,
  );
  return {
    custom: !!custom,
    width,
    span,
    screen,
    screenH,
    bottom,
    front,
    back,
    depth,
    rise,
    seats,
    lights,
    rows: hall.rows,
    cols: hall.cols,
  };
}
export type Room = ReturnType<typeof roomGeometry>;
export const eyePosition = (seat: Seat) =>
  new Vector3(seat.x, seat.y + 1.22, seat.z - 0.08);
export function sightline(room: Room, seat: Seat) {
  const eye = eyePosition(seat);
  return {
    distance: eye.distanceTo(new Vector3(0, room.bottom + room.screenH / 2, 0)),
    angle: (Math.atan2(Math.abs(eye.x), eye.z) * 180) / Math.PI,
  };
}
