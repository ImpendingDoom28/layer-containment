import { PerspectiveCamera, Vector3 } from "three";
import { it, expect } from "vitest";

import { clampZoom, constrainPan, moveRig, seatRig } from "./rigMovement";

it("caps diagonal travel and seats the camera independently of feedback", () => {
  const target = new Vector3();
  moveRig(
    target,
    { forward: true, right: true, left: false, backward: false },
    { x: 0, y: 0 },
    false,
    800,
    600,
    2
  );
  expect(target.length()).toBeCloseTo(2);
  const camera = new PerspectiveCamera();
  seatRig(camera, target, 5);
  const pos = camera.position.clone();
  camera.position.addScalar(0.1);
  seatRig(camera, target, 5);
  expect(camera.position.equals(pos)).toBe(true);
});
it("uses the same limits for both zoom inputs and keeps the board edge reachable", () => {
  expect([0, 10, 100].map((height) => clampZoom(height))).toEqual([5, 10, 15]);
  expect(clampZoom(30, 32)).toBe(30);
  expect(clampZoom(100, 32)).toBe(32);
  const target = new Vector3(-100, 0, 100);
  constrainPan(target, -10, 20);
  expect(target.toArray()).toEqual([-12, 0, 12]);
});
