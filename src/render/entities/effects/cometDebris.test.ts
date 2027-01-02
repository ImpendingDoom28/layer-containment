import { InstancedMesh, Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";

import { createRandomStream } from "../../../game/mechanics/randomStream";
import { createDebrisAnimator, makeShardSeeds } from "./cometDebris";
import { sharedShardGeometry } from "./cometGeometry";

it("launches a bounded, downrange fan that falls back to the surface", () => {
  const seeds = makeShardSeeds(createRandomStream(42));
  const incoming = new Vector3(0.8, 0.6, 0);
  const animate = createDebrisAnimator(seeds, incoming);
  const batch = new InstancedMesh(sharedShardGeometry, undefined, seeds.length);
  const matrix = new Matrix4();
  const head = new Vector3();
  const point = (index: number) => {
    batch.getMatrixAt(index, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  animate(batch, head, 1.2, 0, 0);
  expect(batch.count).toBe(seeds.length);
  const initial = point(0);
  animate(batch, head, 1.4, 0.4, 1);
  expect(batch.count).toBeLessThan(seeds.length);
  const mid = point(0);
  expect(mid.y).toBeGreaterThan(initial.y);
  animate(batch, head, 1.7, 1, 2);
  expect(batch.count).toBe(12);
  expect(point(0).y).toBeCloseTo(0);
  expect(point(0).x).toBeCloseTo(
    seeds[0].x * seeds[0].travel - incoming.x * 0.54
  );
  animate(batch, head, 1.4, 0.4, 1);
  expect(point(0)).toEqual(mid);
  batch.dispose();
  if (!Array.isArray(batch.material)) batch.material.dispose();
});

it("reproduces the impact independently of other random draws", () => {
  const initial = makeShardSeeds(createRandomStream(42));
  expect(makeShardSeeds(createRandomStream(43))).not.toEqual(initial);
  expect(makeShardSeeds(createRandomStream(42))).toEqual(initial);
});
