import { createWorld } from "koota";
import { expect, it } from "vitest";

import {
  getGameplayEntityIds,
  resetGameplayEntityIds,
} from "./gameplayEntityIds";

it("keeps namespaces and worlds independent when reserving and resetting IDs", () => {
  const world = createWorld();
  const otherWorld = createWorld();
  try {
    const ids = getGameplayEntityIds(world);
    ids.enemy.ensureAtLeast(18);
    expect(ids.enemy.getNextId()).toBe(18);
    expect(ids.projectile.getNextId()).toBe(1);
    expect(ids.tower.getNextId()).toBe(1);
    const other = getGameplayEntityIds(otherWorld);
    expect(other.enemy.getNextId()).toBe(1);
    expect(other.enemy.getNextId()).toBe(2);

    resetGameplayEntityIds(world);
    expect(getGameplayEntityIds(world).enemy.getNextId()).toBe(2);
    expect(other.enemy.getNextId()).toBe(3);
  } finally {
    world.destroy();
    otherWorld.destroy();
  }
});
