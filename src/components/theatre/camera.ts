import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { eyePosition, type Room, type Seat } from "./layout";

type View = { yaw: number; tilt: number; zoom: number };
const home = (): View => ({ yaw: 0, tilt: 0, zoom: 1 });
const { degToRad, radToDeg, clamp, euclideanModulo } = MathUtils;

// Wrap the bearing without clamping the drag. Trigonometric projection stays
// continuous across north, even on repeated turns in either direction.
const wrap = (degrees: number) => euclideanModulo(degrees + 180, 360) - 180;

// Invert the time coordinate, then sample cubic-bezier(.22, 1, .36, 1).
export function previewEase(time: number) {
  if (time <= 0 || time >= 1) return MathUtils.clamp(time, 0, 1);
  let low = 0,
    high = 1;
  for (let i = 0; i < 18; i++) {
    const t = (low + high) / 2,
      u = 1 - t;
    const x = 3 * u * u * t * 0.22 + 3 * u * t * t * 0.36 + t * t * t;
    if (x < time) low = t;
    else high = t;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

export class SeatCamera {
  camera = new PerspectiveCamera(35, 1, 0.04, 400);
  private goal = new PerspectiveCamera();
  private from = new PerspectiveCamera();
  private progress = 1;
  private overview = home();
  private look = home();
  private remainingTurn = 0;
  seat?: Seat;
  constructor(private room: Room) {}
  private get view() {
    return this.seat ? this.look : this.overview;
  }
  get bearing() {
    return this.view.yaw;
  }
  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.update(0);
  }
  select(seat: Seat | undefined, reduced: boolean) {
    if (seat === this.seat) return;
    this.from.copy(this.camera);
    this.look = home();
    this.remainingTurn = 0;
    this.seat = seat;
    this.progress = reduced ? 1 : 0;
  }
  // Positive angles rotate the overview camera around +Y or turn the
  // seated viewer to the left. Accumulate button presses between frames.
  turn(degrees: number, instant = false) {
    if (instant) {
      this.view.yaw = wrap(this.view.yaw + degrees);
      this.remainingTurn = 0;
    } else this.remainingTurn += degrees;
  }
  drag(dx: number, dy: number, width = 960) {
    const v = this.view;
    const rate = this.seat
      ? clamp(156 / width, 0.16, 0.45)
      : clamp(280 / width, 0.27, 0.65);
    // Move the model under the pointer when orbiting, and grab the
    // panorama when looking around from one fixed eye position.
    this.turn((this.seat ? dx : -dx) * rate, true);
    v.tilt = clamp(
      v.tilt + dy * (this.seat ? 0.18 : 0.13),
      this.seat ? -62 : -19,
      this.seat ? 55 : 32,
    );
  }
  zoom(amount: number) {
    this.view.zoom = clamp(
      this.view.zoom * amount,
      0.8,
      this.seat ? 1.75 : 2.1,
    );
  }
  reset() {
    this.remainingTurn = 0;
    Object.assign(this.view, home());
  }
  private seatedPose(s: Seat) {
    const r = this.room,
      g = this.goal;
    const eye = eyePosition(s);
    g.position.copy(eye);
    // Apply yaw around the world vertical. Local yaw after lookAt would
    // cause the horizon to roll at the sides of an off-centre seat.
    const yaw = Math.atan2(eye.x, eye.z) + degToRad(this.look.yaw);
    const offsetY = r.bottom + r.screenH / 2 - eye.y;
    const pitch =
      Math.atan2(offsetY, Math.hypot(eye.x, eye.z)) - degToRad(s.r ? 5 : 0);
    const tilt = clamp(
      pitch + degToRad(this.look.tilt),
      degToRad(-74),
      degToRad(74),
    );
    g.rotation.set(tilt, yaw, 0, "YXZ");
    g.fov =
      clamp(radToDeg(2 * Math.atan(0.94 / this.camera.aspect)), 48, 92) /
      this.look.zoom;
  }
  private orbitPose() {
    const r = this.room,
      g = this.goal,
      aspect = this.camera.aspect;
    const yaw = degToRad(this.overview.yaw),
      angle = degToRad(44 + this.overview.tilt);
    const centre = new Vector3(
      0,
      1.25 + r.rise * r.rows * 0.44,
      r.back * 0.467,
    );
    const axis = new Vector3(
      Math.sin(yaw) * Math.cos(angle),
      Math.sin(angle),
      Math.cos(yaw) * Math.cos(angle),
    );
    g.position.copy(centre).add(axis);
    g.lookAt(centre);
    const inverse = g.quaternion.clone().invert(),
      tan = Math.tan(degToRad(35 / 2));
    // Fit both edges of every tier. At 180° the front row and bottom of
    // the projection wall are nearest the camera instead of the last row.
    let distance = 1;
    function fit(x: number, y: number, z: number) {
      const p = new Vector3(x, y, z).sub(centre).applyQuaternion(inverse);
      distance = Math.max(
        distance,
        p.z +
          Math.max(Math.abs(p.y) / tan, Math.abs(p.x) / (aspect * tan)) * 1.09,
      );
    }
    for (const sign of [-1, 1]) {
      for (const y of [0, r.bottom + r.screenH + 0.2])
        fit(sign * (r.screen / 2 + 0.25), y, 0);
      for (const row of [0, r.rows - 1]) {
        for (const y of [row * r.rise, row * r.rise + 1.1]) {
          for (const end of [-0.68, 0.72])
            fit(sign * (r.span / 2 + 1), y, r.front + row * r.depth + end);
        }
      }
    }
    g.position.copy(centre).addScaledVector(axis, distance);
    g.fov = 35 / this.overview.zoom;
  }
  update(deltaSeconds: number) {
    if (this.remainingTurn) {
      const step =
        Math.abs(this.remainingTurn) < 0.04 || deltaSeconds >= 0.5
          ? this.remainingTurn
          : this.remainingTurn * (1 - Math.exp(-deltaSeconds * 15));
      this.view.yaw = wrap(this.view.yaw + step);
      this.remainingTurn -= step;
    }
    if (this.seat) this.seatedPose(this.seat);
    else this.orbitPose();
    this.progress = Math.min(1, this.progress + deltaSeconds / 0.7);
    const t = this.progress,
      ease = previewEase(t);
    this.camera.position.lerpVectors(
      this.from.position,
      this.goal.position,
      ease,
    );
    this.camera.quaternion.slerpQuaternions(
      this.from.quaternion,
      this.goal.quaternion,
      ease,
    );
    this.camera.fov = MathUtils.lerp(this.from.fov, this.goal.fov, ease);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    return t < 1 || !!this.remainingTurn;
  }
}
