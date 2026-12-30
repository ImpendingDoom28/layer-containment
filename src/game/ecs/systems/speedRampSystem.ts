import type { World } from "koota";

import { getLevel } from "../selectors/level";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import { SpeedRamp } from "../traits/speedRamp";

/**
 * Applies the `SpeedRamp` ability: every `tilesPerStep * tileSize` of distance
 * covered permanently raises the speed tier (compounding until `maxMultiplier`).
 * Distance accumulates on the hot `EnemyMotion.speedRampDistance`; a frozen
 * enemy (path-swap telegraph) simply never crosses a threshold. The trait is
 * removed on path end or death, so split/respawned enemies never inherit it.
 */
export const runSpeedRampSystem = (world: World): void => {
  const level = getLevel(world);
  if (!level) return;
  const { tileSize } = level;

  world
    .query(EnemyState, EnemyMotion, SpeedRamp)
    .updateEach(([state, motion, ramp], entity) => {
      if (state.health <= 0 || motion.pathProgress >= 1) {
        entity.remove(SpeedRamp);
        return;
      }

      // The accumulator is last frame's (the movement system runs after this),
      // so steps are attributed one frame late (invisible at 60 Hz). The floor
      // of the running distance fires every step a long frame covers.
      const stepDistance = ramp.config.tilesPerStep * tileSize;
      if (stepDistance <= 0) return;
      const completedSteps = Math.floor(motion.speedRampDistance / stepDistance);
      while (ramp.steps < completedSteps) {
        ramp.steps += 1;
      }
    });
};
