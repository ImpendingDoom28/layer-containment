import { cacheQuery, type World } from "koota";
import { Vector3 } from "three";

import { EnemyMotion, EnemyState } from "../traits/enemy";
import { EnemyPhase } from "../traits/phase";
import { EnemySlow } from "../traits/slow";
import { PathSwap } from "../traits/pathSwap";
import { getSpeedRampMultiplier, SpeedRamp } from "../traits/speedRamp";
import { Position } from "../traits/position";
import { FacingDirection } from "../traits/facing";
import { effectActions } from "../actions/effectActions";
import {
  getPathDirection,
  getPathLength,
  getPositionAlongMultiplePaths,
  isAtPathEnd,
} from "../../../utils/pathUtils";
import { flatFieldToSphereSurface } from "../../../utils/planetSurfaceMapping";
import { getLevel } from "../selectors/level";

/**
 * Regeneration is applied as discrete ticks (<= 10 per second) instead of
 * every frame. A health write is a cold-trait change event, so ticking at
 * 10 Hz keeps per-frame work off the hottest path while the health bar
 * stays visually smooth.
 */
const REGEN_TICK_INTERVAL = 0.1;

// The movement query, cached at module scope (the README's `cacheQuery`
// pattern): it runs every frame over every enemy, and the cached ref skips the
// per-call query hashing.
const enemyMovementQuery = cacheQuery(
  EnemyState,
  EnemyMotion,
  Position,
  FacingDirection
);

// Module-level scratch vectors: a single world, single system instance,
// so they are safe to share.
const scratchSurface = new Vector3();
const scratchNormal = new Vector3();
const scratchEndPos = new Vector3();

export type EnemyMovementSystemOptions = {
  /**
   * Called once when an enemy reaches the end of its path. May be null
   * (main menu scene): the enemy then stays at the end of the path.
   */
  onEnemyReachEnd: ((enemyId: number) => void) | null;
  /**
   * When false, enemies clamped at the path end do not settle the end
   * (effect + removal) yet — they finish it on the first frame where it
   * is true again (resume). Defaults to true.
   */
  canFinish?: boolean;
};

/**
 * Advances all enemies along their paths in a single batched pass.
 *
 * `pathProgress` is a fraction of the enemy's own path, so progress advances
 * by `speed / pathLength` per second — a constant world-space speed
 * regardless of how long the path (or its waypoint gaps) are. (Previously
 * the fraction advanced by a fixed divisor of speed, making enemies move
 * faster in world units on longer paths.)
 *
 * Writes only `EnemyMotion` (hot, unsubscribed by React) per frame; the
 * cold `EnemyState` is written by other systems on discrete events (regen
 * ticks here) and the standalone `EnemySlow` by the ApplySlowSystem.
 * Reaching the end of the path is collected and settled after the query
 * pass so entities are never destroyed mid-iteration.
 */
export const runEnemyMovementSystem = (
  world: World,
  delta: number,
  effectiveTime: number,
  options: EnemyMovementSystemOptions
): void => {
  if (delta <= 0) return;

  // The level's paths and planet radius come from the `IsLevel` entity (the
  // simulation no longer reads the level store): with no level spawned there
  // is nothing to move along.
  const level = getLevel(world);
  if (!level) return;
  const pathWaypoints = level.pathWaypoints;
  const radius = level.radius;
  const { onEnemyReachEnd, canFinish = true } = options;
  const reachedEndIds: number[] = [];

  world
    .query(enemyMovementQuery)
    .updateEach(([state, motion, position, facing], entity) => {
      if (state.health <= 0) return;

      // A path-swap in its telegraph window: the enemy stands still until the
      // PathSwapSystem performs the jump (its `telegraphReadyAt` is then in the
      // past). This is a dedicated freeze on path advancement — a slow (which
      // an Unstoppable enemy can resist) would not reliably hold it. Regen
      // below still runs while frozen, so a healing boss keeps healing during
      // the wind-up.
      const pathSwap = entity.get(PathSwap);
      const frozen = !!pathSwap && pathSwap.telegraphReadyAt > effectiveTime;

      if (!frozen) {
        // Reads the slow state written by the ApplySlowSystem (which runs
        // first in the frame). The enemy carries the EnemySlow trait only while
        // a slow is in effect, so absence means full speed. `until > effectiveTime`
        // (effectiveTime >= 0) already implies the slow is not expired.
        const slow = entity.get(EnemySlow);
        let effectiveSpeed =
          slow && slow.until > effectiveTime && slow.multiplier < 1
            ? state.speed * slow.multiplier
            : state.speed;
        // A phased Phantom moves at its phase speed (the PhaseSystem toggles
        // the flag this frame, before movement runs); slow and phase multiply
        // together — a slow tower still slows it while it is phased.
        const phase = entity.get(EnemyPhase);
        if (phase?.isPhased && state.phase) {
          effectiveSpeed *= state.phase.phaseSpeedMultiplier;
        }
        // A speed-ramp tier (the SpeedRampSystem advances it from the covered
        // distance) multiplies the enemy's speed permanently — the increase
        // never decays, so the enemy keeps moving with the new speed for the
        // rest of the round. Slow and phase multiply on top of it.
        const ramp = entity.get(SpeedRamp);
        if (ramp) {
          effectiveSpeed *= getSpeedRampMultiplier(ramp.config, ramp.steps);
        }

        const path = pathWaypoints[state.pathIndex];
        const pathLength = path ? getPathLength(path) : 0;
        if (pathLength > 0) {
          // The movement pass is the only thing that moves enemies, so this
          // is the exact distance traveled this frame — the accumulator the
          // SpeedRampSystem reads (a frozen enemy never reaches this line, so
          // a telegraph holds its distance too).
          motion.speedRampDistance += effectiveSpeed * delta;
          motion.pathProgress += (effectiveSpeed * delta) / pathLength;
        }

        // Keep the facing aligned to the direction of travel so the enemy
        // always faces down the path (refreshed here so corner turns and
        // mid-path spawns stay correct; spawnEnemy sets the initial value too).
        const direction = path
          ? getPathDirection(path, motion.pathProgress)
          : { x: 1, z: 0 };
        facing.x = direction.x;
        facing.z = direction.z;

        if (isAtPathEnd(motion.pathProgress)) {
          // Clamp the motion to the path end. The hasReachedEnd flag (hot
          // trait) guards the one-shot end effect and removal against
          // re-firing every frame — mirroring the old per-entity ref.
          const endPos = getPositionAlongMultiplePaths(
            pathWaypoints,
            state.pathIndex,
            1
          );
          motion.pathProgress = 1;
          position.x = endPos.x;
          position.y = endPos.y;
          position.z = endPos.z;

          // Deferred end while paused: the enemy is clamped but the end
          // (effect + base damage) settles on the first resumable frame.
          if (!canFinish || motion.hasReachedEnd) return;

          motion.hasReachedEnd = true;

          flatFieldToSphereSurface(
            endPos.x,
            endPos.z,
            radius,
            scratchSurface,
            scratchNormal
          );
          scratchEndPos
            .copy(scratchSurface)
            .addScaledVector(scratchNormal, endPos.y + 0.1);
          effectActions(world).requestSpawnEffect(
            [scratchEndPos.x, scratchEndPos.y, scratchEndPos.z],
            state.color,
            "end"
          );

          if (onEnemyReachEnd) {
            reachedEndIds.push(state.id);
          }
          return;
        }

        const waypoint = getPositionAlongMultiplePaths(
          pathWaypoints,
          state.pathIndex,
          motion.pathProgress
        );
        position.x = waypoint.x;
        position.y = waypoint.y;
        position.z = waypoint.z;
      }

      // Regeneration: discrete ticks on the cold trait. The first pass
      // (lastRegenTick = -1) only establishes the baseline at the current
      // simulation time — no healing for time before the enemy spawned.
      // The baseline must advance on every tick even at full health: with
      // the heal gated on `health < maxHealth` alone, a full-health enemy
      // would freeze the baseline, and the next injury would heal for all
      // the idle time in one burst.
      if (state.regeneration && state.regeneration > 0) {
        if (motion.lastRegenTick < 0) {
          motion.lastRegenTick = effectiveTime;
        } else {
          const elapsed = effectiveTime - motion.lastRegenTick;
          if (elapsed >= REGEN_TICK_INTERVAL) {
            motion.lastRegenTick = effectiveTime;
            if (state.health < state.maxHealth) {
              const healAmount = state.regeneration * elapsed;
              state.health = Math.min(
                state.maxHealth,
                state.health + healAmount
              );
            }
          }
        }
      }
    });

  for (const id of reachedEndIds) {
    onEnemyReachEnd?.(id);
  }
};
