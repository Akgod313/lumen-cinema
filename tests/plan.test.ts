import test from "node:test";
import assert from "node:assert/strict";
import { detect, makePlan, orient } from "../src/lib/planReader";
import { capacity, planSize, planError } from "../src/lib/seatPlan";
import { roomGeometry } from "../src/components/theatre/layout";
import { SeatPicker } from "../src/components/theatre/picking";
import { SeatCamera } from "../src/components/theatre/camera";
import { Vector3 } from "three";
test("solid and outline chair symbols convert with a gap, ignoring the screen", () => {
  for (const filled of [true, false]) {
    const width = 170,
      height = 112,
      data = new Uint8Array(width * height).fill(255);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 6; c++)
        for (let i = 0; i < 12; i++)
          for (let j = 0; j < 12; j++) {
            if (filled || i === 0 || j === 0 || i === 11 || j === 11)
              data[
                (r * 22 + 10 + i) * width + 10 + c * 19 + (c > 2 ? 25 : 0) + j
              ] = 0;
          }
    data.fill(0, 105 * width + 20, 105 * width + 150);
    const { marks, pitch } = detect(data, width, height);
    assert.equal(marks.length, 24);
    const layout = makePlan(marks, pitch, "Bottom");
    assert.equal(layout.length, 4);
    assert.ok(layout[0][3][0] - layout[0][2][0] > 200);
    assert.equal(planError({ ...planSize(layout), layout }), "");
  }
  assert.deepEqual(detect(new Uint8Array(10000), 100, 100).marks, []);
});
test("angled wings retain their gaps, seat order, rotation and picking", () => {
  const marks = [];
  for (let row = 0; row < 13; row++) {
    for (let i = 0; i < 7; i++) {
      marks.push({ x: i * 10 - row * 2, y: row * 17 + i * 2 });
      marks.push({ x: 280 + i * 10 + row * 2, y: row * 17 + (6 - i) * 2 });
    }
    if (row < 12)
      for (let i = 0; i < 12; i++)
        marks.push({ x: 115 + i * 10, y: row * 17 + 4 });
  }
  const layout = makePlan(marks, 10, "Top");
  const hall = {
    id: "fan",
    name: "Fan",
    rotation: 0,
    price: 300,
    format: "2D" as const,
    layout,
    ...planSize(layout),
  };
  assert.equal(planError(hall), "");
  assert.equal(capacity(hall), 326);
  assert.equal(layout.length, 13);
  const room = roomGeometry(hall),
    picker = new SeatPicker(room),
    rig = new SeatCamera(room);
  rig.resize(1.5);
  rig.update(1);
  const s = room.seats.find((v) => v.id === "A2")!;
  assert.ok(s.angle > 0);
  const p = new Vector3(s.x, s.y + 0.92, s.z + 0.25).project(rig.camera);
  assert.equal(picker.pick(rig.camera, p.x, p.y)?.id, s.id);
  assert.deepEqual(orient({ x: 4, y: 8 }, "Left"), { x: -8, y: 4 });
  assert.deepEqual(orient({ x: 4, y: 8 }, "Right"), { x: 8, y: -4 });
});

test("removing a seat leaves a gap without splitting the row", () => {
  const points = Array.from({ length: 48 }, (_, i) => ({
    x: 10 * (i % 12),
    y: 15 * Math.floor(i / 12),
  }));
  const layout = makePlan(
    points.filter((_, i) => i !== 18),
    10,
    "Top",
  );
  assert.deepEqual(
    layout.map((row) => row.length),
    [12, 11, 12, 12],
  );
  assert.deepEqual(layout[1][6], [700, 150]);
});
