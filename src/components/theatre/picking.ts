import {
  Box3,
  Matrix4,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
  type PerspectiveCamera,
} from "three";
import type { Room, Seat } from "./layout";

// Seat-local volumes match the upholstered back, seat pan and arms. Find the
// nearest intersection, including occupied seats, so a click can't pass through
// a booked chair and select one behind it.
export class SeatPicker {
  private ray = new Raycaster();
  private point = new Vector3();
  private local = new Ray();
  private boxes: { seat: Seat; parts: Box3[]; inverse: Matrix4 }[];
  constructor(room: Room) {
    this.boxes = room.seats.map((seat) => {
      const origin = new Vector3(seat.x, seat.y, seat.z);
      const back = new Box3(
        new Vector3(-0.4, 0.28, 0.12),
        new Vector3(0.4, 1.12, 0.4),
      );
      const base = new Box3(
        new Vector3(-0.45, 0.09, -0.44),
        new Vector3(0.45, 0.61, 0.37),
      );
      return {
        seat,
        parts: [back, base],
        inverse: new Matrix4()
          .makeRotationY(-seat.angle)
          .setPosition(origin)
          .invert(),
      };
    });
  }
  pick(camera: PerspectiveCamera, x: number, y: number) {
    this.ray.setFromCamera(new Vector2(x, y), camera);
    let nearest = Infinity,
      hit: Seat | undefined;
    for (const { seat, parts, inverse } of this.boxes) {
      this.local.copy(this.ray.ray).applyMatrix4(inverse);
      for (const box of parts) {
        if (!this.local.intersectBox(box, this.point)) continue;
        const distance = this.point.distanceToSquared(this.local.origin);
        if (distance < nearest) {
          nearest = distance;
          hit = seat;
        }
      }
    }
    return hit;
  }
}
