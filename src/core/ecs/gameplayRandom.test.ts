import { createWorld } from "koota";
import { expect, it } from "vitest";

import { getGameplayRandom, seedGameplayRandom } from "./gameplayRandom";

it("keeps interleaved worlds on their own seeded streams", () => {
  const a = createWorld();
  const b = createWorld();
  try {
    const aRandom = seedGameplayRandom(a, 42);
    const bRandom = seedGameplayRandom(b, 42);
    const first = aRandom();
    const second = aRandom();
    expect(bRandom()).toBe(first);
    Math.random();
    expect(getGameplayRandom(b)()).toBe(second);
    expect(seedGameplayRandom(a, 42)()).toBe(first);
    expect(getGameplayRandom(a)()).toBe(second);
  } finally {
    a.destroy();
    b.destroy();
  }
});
