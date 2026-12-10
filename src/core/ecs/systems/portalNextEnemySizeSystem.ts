import type { World } from "koota";

import { useGameStore } from "../../stores/useGameStore";
import { useWaveStore } from "../../stores/useWaveStore";
import type { PortalNextEnemySizes } from "../../../utils/portalNextEnemySize";
import { getLevel } from "../selectors/level";
import { IsPortal, PendingSpawn, PortalPath, SpawnQueue, SpawnsFrom } from "../traits/wave";

/**
 * Publishes the per-portal body size of the *next* enemy each portal will
 * spawn (or `null` when it emits no more), driven off the world: for every
 * portal entity, the first pending spawn (lowest `SpawnQueue.order`) that
 * `SpawnsFrom` it — bosses are excluded (a portal never sizes to the boss).
 * The portals read the result from the wave store and ease their size to the
 * specific enemy about to emerge. Called when the next wave's queue is
 * (re)built and after every spawn.
 */
export const runPortalNextEnemySizeSystem = (world: World): void => {
  // The level's path count comes from the `IsLevel` entity (the simulation no
  // longer reads the level store); `enemyTypes` is the game config.
  const level = getLevel(world);
  const { enemyTypes } = useGameStore.getState();
  if (!level || level.pathWaypoints.length === 0) return;
  const enemySizes: Record<string, number> = {};
  for (const [type, config] of Object.entries(enemyTypes ?? {})) {
    enemySizes[type] = config.size;
  }

  const sizes: PortalNextEnemySizes = {};
  for (const portal of world.query(IsPortal, PortalPath)) {
    const index = portal.get(PortalPath)!.index;
    let size: number | null = null;
    let bestOrder = Number.POSITIVE_INFINITY;
    world
      .query(SpawnsFrom(portal), SpawnQueue, PendingSpawn)
      .readEach(([queue, data]) => {
        if (data.boss) return; // the boss doesn't size its portal
        if (queue.order >= bestOrder) return;
        const typeSize = enemySizes[data.type];
        if (typeSize === undefined) return;
        bestOrder = queue.order;
        size = typeSize;
      });
    sizes[index] = size;
  }

  useWaveStore.getState().setPortalNextEnemySize(sizes);
};
