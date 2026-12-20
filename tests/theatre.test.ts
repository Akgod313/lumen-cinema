import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { roomGeometry, eyePosition } from "../src/components/theatre/layout";
import { SeatCamera } from "../src/components/theatre/camera";
import { SeatPicker } from "../src/components/theatre/picking";
const hall = {
  id: "cinema",
  name: "Orbit",
  rows: 7,
  cols: 12,
  format: "Dolby Atmos" as const,
  rotation: 0,
  price: 300,
};
const room = roomGeometry(hall);

test("overview fits the seat field at every bearing on wide and narrow displays", () => {
  for (const [rows, cols] of [
    [3, 4],
    [7, 12],
    [14, 20],
    [14, 4],
    [3, 20],
  ]) {
    const geometry = roomGeometry({ ...hall, rows, cols });
    for (const aspect of [0.58, 1, 1.8, 2.4]) {
      const rig = new SeatCamera(geometry);
      rig.resize(aspect);
      const start = rig.camera.position.clone();
      for (let i = 1; i <= 36; i++) {
        rig.turn(10);
        rig.update(1);
        for (const s of geometry.seats) {
          const p = new Vector3(s.x, s.y + 0.7, s.z + 0.18).project(rig.camera);
          assert.ok(
            Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1 && p.z > 0,
            `Seat ${s.id} outside camera at ${10 * i}°`,
          );
        }
        if (i === 18) assert.ok(rig.camera.position.z < 0);
      }
      assert.ok(rig.camera.position.distanceTo(start) < 1e-6);
    }
  }
});
test("dragging wraps continuously across north with no hard stop in either mode", () => {
  const rig = new SeatCamera(room);
  rig.resize(1.6);
  for (const seat of [undefined, room.seats[14]]) {
    rig.select(seat, true);
    rig.update(1);
    const first = rig.camera.getWorldDirection(new Vector3());
    const sign = seat ? 1 : -1;
    const width = 800;
    const dx = (sign * width * 10) / (seat ? 156 : 280);
    for (let i = 0; i < 180; i++) {
      rig.drag(dx, 0, width);
      rig.update(1);
      assert.ok(
        Math.abs(rig.bearing - (((i + 1) * 10 + 180) % 360) + 180) < 1e-6,
      );
    }
    assert.ok(
      first.distanceTo(rig.camera.getWorldDirection(new Vector3())) < 1e-6,
    );
    for (let i = 0; i < 18; i++) {
      rig.drag(-dx, 0, width);
      rig.update(1);
    }
    // A half turn reverses the horizontal components and preserves pitch.
    const reversed = new Vector3(-first.x, first.y, -first.z);
    assert.ok(
      reversed.distanceTo(rig.camera.getWorldDirection(new Vector3())) < 1e-6,
    );
    rig.reset();
    rig.update(1);
    assert.ok(
      first.distanceTo(rig.camera.getWorldDirection(new Vector3())) < 1e-6,
    );
  }
});
test("360 degree comparison keeps the horizon level and eye fixed at each seat", () => {
  const rig = new SeatCamera(room);
  rig.resize(1.6);
  rig.turn(135);
  rig.update(1);
  const original = rig.camera.position.clone();
  for (const seat of [room.seats[0], room.seats[42], room.seats.at(-1)!]) {
    rig.select(seat, false);
    rig.update(1);
    const facing = rig.camera.getWorldDirection(new Vector3());
    for (let n = 1; n <= 8; n++) {
      rig.turn(-45);
      for (let step = 0; step < 40; step++) rig.update(0.02);
      assert.ok(rig.camera.position.distanceTo(eyePosition(seat)) < 1e-7);
      const right = new Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion);
      assert.ok(Math.abs(right.y) < 1e-7);
      const current = rig.camera.getWorldDirection(new Vector3());
      if (n === 4) assert.ok(current.z > 0);
      if (n === 8) assert.ok(facing.distanceTo(current) < 1e-6);
    }
  }
  rig.select(undefined, false);
  rig.update(1);
  assert.ok(original.distanceTo(rig.camera.position) < 1e-6);
});
test("picking uses the rotated 3D chair geometry, including the reverse angle", () => {
  const rig = new SeatCamera(room),
    picker = new SeatPicker(room);
  rig.resize(1.65);
  for (let i = 0; i < 8; i++) {
    rig.turn(45, true);
    rig.update(1);
    for (const seat of [room.seats[0], room.seats[42], room.seats.at(-1)!]) {
      const p = new Vector3(seat.x, seat.y + 0.94, seat.z + 0.26).project(
        rig.camera,
      );
      assert.equal(picker.pick(rig.camera, p.x, p.y)?.id, seat.id);
    }
    const aisle = new Vector3(room.lights[0], 0, room.front).project(
      rig.camera,
    );
    if (i === 7)
      assert.equal(picker.pick(rig.camera, aisle.x, aisle.y), undefined);
  }
});
