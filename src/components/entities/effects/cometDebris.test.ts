import { Mesh } from "three";
import { expect, it } from "vitest";

import { animateDebris, makeShardSeeds } from "./cometDebris";

it("moves each mounted shard along its seeded bearing", () => {
  const seeds = makeShardSeeds();
  const shard = new Mesh();
  animateDebris([null, shard], seeds, 1, 0.5);
  expect(Math.hypot(shard.position.x, shard.position.z)).toBeCloseTo(
    0.25 + seeds[1].travel
  );
  expect(shard.position.y).toBeCloseTo(seeds[1].rise);
  expect(shard.rotation.x).toBeCloseTo(seeds[1].spin * 0.5 + seeds[1].phase);
  shard.geometry.dispose();
  if (!Array.isArray(shard.material)) shard.material.dispose();
});
