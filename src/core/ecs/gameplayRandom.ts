import type { World } from "koota";

const streams = new WeakMap<World, () => number>();

/** Start a world-local Mulberry32 stream, using fresh entropy for unseeded runs. */
export const seedGameplayRandom = (
  world: World,
  seed = globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
) => {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x100000000;
  };
  streams.set(world, random);
  return random;
};

export const getGameplayRandom = (world: World) =>
  streams.get(world) ?? seedGameplayRandom(world);
