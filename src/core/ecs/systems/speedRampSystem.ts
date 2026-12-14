import type { World } from "koota";

import { getLevel } from "../selectors/level";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import { SpeedRamp } from "../traits/speedRamp";

/**
 * Applies the generic `SpeedRamp` ability: every `tilesPerStep` tiles of
 * path distance an enemy covers permanently raises its speed tier (the
 * movement system multiplies the enemy's speed by the current tier's factor
 * for the rest of the round — there is no decaying window).
 *
 * Distance is accumulated on the hot `EnemyMotion.speedRampDistance` by the
 * movement system (the only thing that moves enemies — see the trait's doc):
 * a "path tile" means actual ground covered (a tile is the level's `tileSize`
 * world units — the step threshold is `tilesPerStep * tileSize`, read from
 * the `IsLevel` entity). Accumulating keeps the tier from double-firing when
 * a long frame crosses several thresholds in one pass, and nothing advances
 * while the enemy's progress is frozen (a path-swap telegraph): the distance
 * stops growing, so no threshold is crossed — the pending step fires once
 * movement resumes. A path-swap re-assignment keeps the progress fraction, so
 * the path-swap system rescales the accumulator to the new path's distance
 * for that fraction instead of counting the re-assignment as travel.
 *
 * The tier is unbounded in steps: each step's multiplier compounds
 * (`base * growth^(steps-1)`) until it hits `maxMultiplier`, at which point
 * the steps keep counting at the capped speed for the rest of the path — the
 * "the more of the path it covers, the faster it gets" design (the Sector 3
 * Coil Runner keeps accelerating on its long spiral). The trait is removed
 * only when the enemy reaches the path end or dies (the same consumption
 * pattern as the phase and path-swap systems), so a re-spawned or split
 * enemy never inherits it.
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

      // The movement system runs after this one in the pipeline, so the
      // accumulator seen here is last frame's — the step is attributed to the
      // frame that moved the enemy, one frame late (invisible at 60 Hz). The
      // hot motion field is the running distance; the completed-step count is
      // its floor, so a long frame fires every step it covers and a frozen
      // enemy (a path-swap telegraph) simply never crosses a threshold — the
      // pending step fires once movement resumes.
      const stepDistance = ramp.config.tilesPerStep * tileSize;
      if (stepDistance <= 0) return;
      const completedSteps = Math.floor(motion.speedRampDistance / stepDistance);
      while (ramp.steps < completedSteps) {
        ramp.steps += 1;
      }
    });
};
