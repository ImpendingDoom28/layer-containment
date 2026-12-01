import type { WaveEnemyGroup } from "../core/types/game";

type EnemySizes = Record<string, number>;

/**
 * The body radius of the enemy the portal should adjust to for the *next* wave
 * (the one about to spawn from this portal), or `null` for a portal that should
 * sit at its default size.
 *
 * The portal scales to the enemy emerging from it so it reads as the source of
 * that enemy rather than a generic fixture. It mirrors the next-wave preview's
 * per-portal resolution:
 *   - the *largest* enemy the portal emits (a tank reads as a wide opening, a
 *     fast unit as a modest one). The largest is a stable choice: it doesn't
 *     depend on the queue's random draw order, so the portal's size is
 *     deterministic for a given wave.
 *   - if the portal emits no enemy of its own, `null` (the default size).
 *
 * `groups` are the next wave's enemy groups as they will actually spawn
 * (Reinforcements-scaled and capped — see `applyEnemyUpgradeCounts`). Bosses are
 * excluded automatically: the level boss lives in a separate `boss` config, not
 * in these groups, so the portal never scales to it.
 *
 * `enemySizes` maps enemy type to body radius (built from `enemyTypes`).
 */
export const getPortalEnemySize = (
  groups: WaveEnemyGroup[],
  pathIndex: number,
  pathCount: number,
  enemySizes: EnemySizes
): number | null => {
  let max = 0;
  let any = false;
  for (const group of groups) {
    // How many of this group's enemies emit from this portal (mirrors the
    // preview's per-portal share).
    let countHere: number;
    if (group.pathIndex !== undefined) {
      if (group.pathIndex !== pathIndex) continue;
      countHere = group.count;
    } else if (pathCount > 1) {
      const base = Math.floor(group.count / pathCount);
      const remainder = group.count % pathCount;
      countHere = base + (pathIndex < remainder ? 1 : 0);
    } else {
      countHere = group.count;
    }
    if (countHere <= 0) continue;
    const size = enemySizes[group.type];
    if (size !== undefined) {
      any = true;
      if (size > max) max = size;
    }
  }
  return any ? max : null;
};
