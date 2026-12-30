import type { World } from "koota";

import { createIdCounter } from "../../shared/idCounter";

const createGameplayEntityIds = () => ({
  tower: createIdCounter(),
  enemy: createIdCounter(),
  projectile: createIdCounter(),
});

const idsByWorld = new WeakMap<
  World,
  ReturnType<typeof createGameplayEntityIds>
>();

export const getGameplayEntityIds = (world: World) => {
  const existing = idsByWorld.get(world);
  if (existing) return existing;

  const ids = createGameplayEntityIds();
  idsByWorld.set(world, ids);
  return ids;
};

export const resetGameplayEntityIds = (world: World) => {
  // Keep the first generated ID at 2 after a run reset, as before.
  for (const ids of Object.values(getGameplayEntityIds(world))) {
    ids.getNextId(true);
  }
};
