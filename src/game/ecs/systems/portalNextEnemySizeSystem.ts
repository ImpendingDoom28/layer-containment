import type { World } from "koota";

import { GameConfigEnemyTypes } from "../traits/gameConfig";
import { getLevel } from "../selectors/level";
import {
  IsPortal,
  IsWaveState,
  PendingSpawn,
  PortalNextEnemySize,
  PortalPath,
  SpawnQueue,
  SpawnsFrom,
} from "../traits/wave";

/**
 * Publishes the per-portal body size of the next enemy each portal will spawn
 * (the first pending spawn by `SpawnQueue.order`; bosses excluded), keyed by
 * path index. Called when the queue is (re)built and after every spawn.
 */
export const runPortalNextEnemySizeSystem = (world: World): void => {
  // Path count from `IsLevel`; `enemyTypes` from the game config on the world.
  const level = getLevel(world);
  const enemyTypes = world.get(GameConfigEnemyTypes) ?? null;
  if (!level || level.pathWaypoints.length === 0) return;
  const enemySizes: Record<string, number> = {};
  for (const [type, config] of Object.entries(enemyTypes ?? {})) {
    enemySizes[type] = config.size;
  }

  const sizes: Record<number, number | null> = {};
  for (const portal of world.query(IsPortal, PortalPath)) {
    const index = portal.get(PortalPath)!.index;
    let size: number | null = null;
    let bestOrder = Number.POSITIVE_INFINITY;
    world
      .query(SpawnsFrom(portal), SpawnQueue, PendingSpawn)
      .readEach(([queue, data]) => {
        if (data.boss) return;
        if (queue.order >= bestOrder) return;
        const typeSize = enemySizes[data.type];
        if (typeSize === undefined) return;
        bestOrder = queue.order;
        size = typeSize;
      });
    sizes[index] = size;
  }

  // The guard keeps a bare-world call a no-op instead of crashing.
  const waveState = world.queryFirst(IsWaveState);
  if (!waveState) return;
  waveState.set(PortalNextEnemySize, sizes);
};
