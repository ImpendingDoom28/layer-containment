import { Color, Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";

import { createBurstDebris, getBurstSurface } from "./burstDebris";
import { createBurstMaterial } from "./burstMaterial";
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
  expect(at("spawn", 0.75).x).toBeGreaterThan(at("spawn", 0.15).x);
  const distanceFromPath = ({ y, z }: Vector3) => Math.hypot(y, z);
  expect(distanceFromPath(at("spawn", 0.75))).toBeGreaterThan(
    distanceFromPath(at("spawn", 0.15))
  );
  expect(radial(at("sale", 0.75))).toBeLessThan(radial(at("sale", 0.15)));
  expect(at("sale", 0.75).y).toBeGreaterThan(at("sale", 0.15).y);
  expect(radial(at("death", 0.75))).toBeGreaterThan(radial(at("death", 0.15)));
  expect(at("death", 0.95).y).toBeLessThan(at("death", 0.48).y);
  expect(at("end", 0.15).y).toBeGreaterThan(at("death", 0.15).y);
  expect(radial(at("end", 0.75))).toBeLessThan(radial(at("end", 0.15)));
  expect(sample("death", 0.33)).toEqual(sample("death", 0.33));
});

it("keeps death debris compact and uses the same tint for each fragment", () => {
  const tint = new Color("#22c55e");
  const write = createBurstDebris(
    "death",
    tint,
    new Vector3(),
    new Quaternion(),
    0.25
  );
  for (const progress of [0, 0.25, 0.5, 0.75, 0.99]) {
    write(
      (x, y, z, color) => {
        expect(color.equals(tint)).toBe(true);
        expect(Math.hypot(x, z)).toBeLessThan(0.8);
        expect(y).toBeLessThan(0.4);
      },
      progress,
      0
    );
  }
});

it("uses the same red for core damage from differently colored enemies", () => {
  const green = createBurstMaterial("end", "#22c55e");
  const blue = createBurstMaterial("end", "#3278ff");
  try {
    const tint = green.uniforms.uTint.value;
    expect(tint.equals(blue.uniforms.uTint.value)).toBe(true);
    expect(tint.r).toBeGreaterThan(4 * Math.max(tint.g, tint.b));
    createBurstDebris("end", tint, new Vector3(), new Quaternion(), 0.25)(
      (_x, _y, _z, color) => expect(color.equals(tint)).toBe(true),
      0.25,
      0
    );
  } finally {
    green.material.dispose();
    blue.material.dispose();
  }
});
