import type { EnemyType } from "../core/types/game";

/**
 * A spawn-queue item as the wave system builds it (the delay and upgrade
 * fields are irrelevant here, so they're omitted — the wave system's
 * `SpawnQueueItem` is structurally assignable to this). `boss` is present
 * (truthy) for the level boss.
 */
export type PortalQueueItem = {
  type: EnemyType;
  /** Portal (path index) the enemy emerges from; omitted for single-portal levels. */
  pathIndex?: number;
  /** Present for the level boss (excluded from portal sizing). */
  boss?: unknown;
};

/** Per-portal body size of the next enemy that portal will spawn (or null). */
export type PortalNextEnemySizes = Record<number, number | null>;

/**
 * For each portal, the body size of the *next* enemy that portal will spawn
 * (the first item in `queue` at index >= `startIndex` belonging to that
 * portal), or `null` if it emits no more enemies.
 *
 * This is what drives the portal adjusting its size to the specific enemy
 * about to emerge from it (a wraith makes it small, a tankee makes it wide).
 * It reads the *live, draining* spawn queue — the order the wave was built
 * with — so the portal always matches the exact next enemy, not a guess.
 *
 * Bosses are excluded (a portal never sizes to the boss — it has its own
 * spectacle). Single-portal levels carry no `pathIndex`, so every enemy
 * belongs to portal 0.
 *
 * `enemySizes` maps enemy type to body radius (built from `enemyTypes`).
 */
export const getPortalNextEnemySizes = (
  queue: PortalQueueItem[],
  startIndex: number,
  pathCount: number,
  enemySizes: Record<string, number>
): PortalNextEnemySizes => {
  const sizes: PortalNextEnemySizes = {};
  for (let p = 0; p < pathCount; p++) sizes[p] = null;
  for (let i = startIndex; i < queue.length; i++) {
    const item = queue[i];
    if (item.boss) continue; // the boss doesn't size its portal
    const portal = item.pathIndex ?? 0; // single-portal levels: everything is portal 0
    if (portal < 0 || portal >= pathCount) continue;
    if (sizes[portal] !== null) continue; // already found this portal's next enemy
    const size = enemySizes[item.type];
    if (size !== undefined) sizes[portal] = size;
  }
  return sizes;
};
