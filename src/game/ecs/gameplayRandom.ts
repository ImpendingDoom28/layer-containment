import type { World } from "koota";

import { createRandomStream } from "../mechanics/randomStream";

const streams = new WeakMap<World, () => number>();

/** Start a world-local Mulberry32 stream, using fresh entropy for unseeded runs. */
export const seedGameplayRandom = (
  world: World,
  seed = globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
) => {
  const random = createRandomStream(seed);
  streams.set(world, random);
  return random;
};

export const getGameplayRandom = (world: World) =>
  streams.get(world) ?? seedGameplayRandom(world);
