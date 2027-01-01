import { Color, Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";

import { createBurstDebris, getBurstSurface } from "./burstDebris";
import type { BurstKind } from "./burstSilhouettes";

it("aligns the cue and debris up axis with the planet tangent", () => {
  const position = new Vector3(9, 0, -5);
  const rotation = getBurstSurface(position, 100);
  const up = new Vector3(0, 1, 0).applyQuaternion(rotation);
  const tangent = new Vector3(9, 99.8, -5).normalize();
  expect(up.distanceTo(tangent)).toBeLessThan(1e-6);
});

it("uses different, deterministic particle trajectories for the four events", () => {
  const origin = new Vector3();
  const surface = new Quaternion();
  const sample = (kind: BurstKind, age: number) => {
    const points: Vector3[] = [];
    createBurstDebris(
      kind,
      new Color("#22c55e"),
      origin,
      surface,
      0.25
    )(
      (x, y, z) => {
        points.push(new Vector3(x, y, z));
      },
      age,
      0
    );
    return points;
  };
  const at = (kind: BurstKind, age: number) => sample(kind, age)[0];
  const radial = ({ x, z }: Vector3) => Math.hypot(x, z);
  expect(radial(at("spawn", 0.75))).toBeLessThan(radial(at("spawn", 0.15)));
  expect(radial(at("sale", 0.75))).toBeLessThan(radial(at("sale", 0.15)));
  expect(at("sale", 0.75).y).toBeGreaterThan(at("sale", 0.15).y);
  expect(radial(at("death", 0.75))).toBeGreaterThan(radial(at("death", 0.15)));
  expect(at("death", 0.95).y).toBeLessThan(at("death", 0.48).y);
  expect(at("end", 0.15).y).toBeGreaterThan(at("death", 0.15).y);
  expect(sample("death", 0.33)).toEqual(sample("death", 0.33));
});
