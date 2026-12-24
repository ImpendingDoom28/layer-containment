import type { World } from "koota";

import {
  getPositionAlongMultiplePaths,
  getPathDirection,
} from "../../../utils/pathUtils";
import { getLevel } from "../selectors/level";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import { FacingDirection } from "../traits/facing";
import {
  PATH_SWAP_ARRIVAL_SECONDS,
  PATH_SWAP_TELEGRAPH_SECONDS,
  PathSwap,
} from "../traits/pathSwap";
import { Position } from "../traits/position";

export type PathSwapSystemOptions = {
  /** Pause-adjusted simulation time; the telegraph countdown runs on it. */
  simulationTimeSeconds: number;
};

/**
 * Generic `PathSwap` ability: as `pathProgress` crosses each rule's
 * `atProgress`, the enemy is re-assigned onto `targetPathIndex` while keeping
 * its `pathProgress`. Each cross is telegraphed one second ahead
 * (`telegraphReadyAt`); the enemy stands still until then and the view shows a
 * wind-up ring. The cross rewrites `pathIndex` and re-places the enemy in
 * place (a chained telegraph freezes the enemy before the movement pass can
 * re-derive its position). Each rule fires at most once; the trait is removed
 * when the last rule is consumed or the enemy reaches the path end.
 */
export const runPathSwapSystem = (
  world: World,
  options: PathSwapSystemOptions
): void => {
  const { simulationTimeSeconds } = options;
  // The level's paths come from the `IsLevel` entity.
  const level = getLevel(world);
  if (!level) return;
  const pathWaypoints = level.pathWaypoints;

  // EnemyState/EnemyMotion are written in place; Position/FacingDirection are
  // re-placed in place (spawnEnemy always adds all four).
  world
    .query(PathSwap, EnemyState, EnemyMotion, Position, FacingDirection)
    .updateEach(([swap, state, motion, position, facing], entity) => {
      if (state.health <= 0) {
        entity.remove(PathSwap);
        return;
      }

      // No rules left: keep the trait only while the arrival burst of the last
      // cross is still playing.
      if (swap.nextSwap >= swap.swaps.length) {
        if (
          swap.lastCrossAt === 0 ||
          simulationTimeSeconds - swap.lastCrossAt >= PATH_SWAP_ARRIVAL_SECONDS
        ) {
          entity.remove(PathSwap);
        }
        return;
      }

      // At the path end no further cross is possible.
      if (motion.pathProgress >= 1) {
        entity.remove(PathSwap);
        return;
      }

      // A telegraph is in flight: when its timestamp is reached, perform the
      // pending cross.
      if (swap.telegraphReadyAt > 0) {
        if (simulationTimeSeconds < swap.telegraphReadyAt) return;

        const rule = swap.swaps[swap.nextSwap];
        const targetPathIndex = rule.targetPathIndex;
        const valid =
          targetPathIndex >= 0 &&
          targetPathIndex < pathWaypoints.length &&
          targetPathIndex !== state.pathIndex;

        // An invalid or no-op re-assignment (a target equal to the current
        // path) is skipped without moving.
        swap.nextSwap += 1;
        swap.telegraphReadyAt = 0;
        if (valid) {
          // Re-assign to the target path, keeping the current progress fraction.
          state.pathIndex = targetPathIndex;
          swap.lastCrossAt = simulationTimeSeconds;

          // Place the enemy at the new location right away: a chained telegraph
          // freezes the enemy before the movement pass can re-derive its
          // position, so without this it would render on the old path while
          // standing on the new one.
          const point = getPositionAlongMultiplePaths(
            pathWaypoints,
            targetPathIndex,
            motion.pathProgress
          );
          position.x = point.x;
          position.y = point.y;
          position.z = point.z;
          const direction = getPathDirection(
            pathWaypoints[targetPathIndex],
            motion.pathProgress
          );
          facing.x = direction.x;
          facing.z = direction.z;
        }
      }

      // If the next rule is already due, open its telegraph.
      if (
        swap.telegraphReadyAt === 0 &&
        swap.nextSwap < swap.swaps.length &&
        motion.pathProgress >= swap.swaps[swap.nextSwap].atProgress
      ) {
        swap.telegraphReadyAt = simulationTimeSeconds + PATH_SWAP_TELEGRAPH_SECONDS;
      }
    });
};
