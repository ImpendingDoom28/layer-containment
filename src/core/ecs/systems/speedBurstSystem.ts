import type { World } from "koota";

import { getLevel } from "../selectors/level";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import {
  SPEED_BURST_WINDOW_SECONDS,
  SpeedBurst,
} from "../traits/speedBurst";

export type SpeedBurstSystemOptions = {
  /**
   * Current simulation time (the pause-adjusted clock the movement system
   * uses). The burst windows run on it, so a burst in flight pauses with the
   * game.
   */
  simulationTimeSeconds: number;
};

/**
 * Applies the generic `SpeedBurst` ability: every `tilesPerStep` tiles of
 * path distance an enemy covers, it stamps a burst window for
 * `SPEED_BURST_WINDOW_SECONDS` (the movement system reads the window off the
 * trait and applies the current tier's speed multiplier while it is in
 * flight; this system only advances the tier).
 *
 * Distance is accumulated on the hot `EnemyMotion.speedBurstDistance` by the
 * movement system (the only thing that moves enemies — see the trait's doc):
 * a "path tile" means actual ground covered (a tile is the level's `tileSize`
 * world units — the step threshold is `tilesPerStep * tileSize`, read from
 * the `IsLevel` entity). Accumulating keeps the tier from double-firing when
 * a long frame crosses a threshold mid-window, and nothing fires while the
 * enemy's progress is frozen (a path-swap telegraph): the distance stops
 * growing, so no threshold is crossed and no window is stamped during the
 * freeze — the pending step fires once movement resumes. A path-swap
 * re-assignment keeps the progress fraction, so the path-swap system rescales
 * the accumulator to the new path's distance for that fraction instead of
 * counting the re-assignment as travel.
 *
 * The tier is unbounded in steps: each step's multiplier compounds
 * (`base * growth^(steps-1)`) until it hits `maxMultiplier`, at which point
 * the windows keep firing at the capped speed for the rest of the path — the
 * "the more of the path it covers, the faster it gets" design (the Sector 3
 * Coil Runner keeps pulsing on its long spiral). The trait is removed only
 * when the enemy reaches the path end or dies (the same consumption pattern
 * as the phase and path-swap systems), so a re-spawned or split enemy never
 * inherits it.
 */
export const runSpeedBurstSystem = (
  world: World,
  options: SpeedBurstSystemOptions
): void => {
  const { simulationTimeSeconds } = options;
  const level = getLevel(world);
  if (!level) return;
  const { tileSize } = level;

  world
    .query(EnemyState, EnemyMotion, SpeedBurst)
    .updateEach(([state, motion, burst], entity) => {
      if (state.health <= 0 || motion.pathProgress >= 1) {
        entity.remove(SpeedBurst);
        return;
      }

      // The movement system runs after this one in the pipeline, so the
      // accumulator seen here is last frame's — the step is attributed to the
      // frame that moved the enemy, one frame late (invisible at 60 Hz). The
      // hot motion field is the running distance; the completed-step count is
      // its floor, so a long frame fires every step it covers and a frozen
      // enemy (a path-swap telegraph) simply never crosses a threshold — the
      // pending step fires once movement resumes, and a window is never
      // stamped during the freeze.
      const stepDistance = burst.config.tilesPerStep * tileSize;
      if (stepDistance <= 0) return;
      const completedSteps = Math.floor(motion.speedBurstDistance / stepDistance);
      while (burst.steps < completedSteps) {
        burst.steps += 1;
        burst.burstUntil =
          simulationTimeSeconds + SPEED_BURST_WINDOW_SECONDS;
      }
    });
};
