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

// Cached at module scope to skip the per-call query hashing.
const enemyMovementQuery = cacheQuery(
  EnemyState,
  EnemyMotion,
  Position,
  FacingDirection
);

// Safe to share: single world, single system instance.
const scratchSurface = new Vector3();
const scratchNormal = new Vector3();
const scratchEndPos = new Vector3();

export type EnemyMovementSystemOptions = {
  /** Called once when an enemy reaches the end of its path; null (main menu) = it stays there. */
  onEnemyReachEnd: ((enemyId: number) => void) | null;
  /** When false, enemies at the path end do not settle yet. Defaults to true. */
  canFinish?: boolean;
};

/**
 * Advances all enemies in one batched pass; `pathProgress` is a fraction of the
 * enemy's own path (constant world-space speed). Path-end arrivals are settled
 * after the query pass so entities are never destroyed mid-iteration.
 */
export const runEnemyMovementSystem = (
  world: World,
  delta: number,
  effectiveTime: number,
  options: EnemyMovementSystemOptions
): void => {
  if (delta <= 0) return;

  // Paths and planet radius come from the `IsLevel` entity; no level = nothing to move along.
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

      // Path-swap telegraph: a dedicated freeze on path advancement (a slow
      // could be resisted). Regen still runs while frozen.
      const pathSwap = entity.get(PathSwap);
      const frozen = !!pathSwap && pathSwap.telegraphReadyAt > effectiveTime;

      if (!frozen) {
        // EnemySlow is present only while a slow is in effect.
        const slow = entity.get(EnemySlow);
        let effectiveSpeed =
          slow && slow.until > effectiveTime && slow.multiplier < 1
            ? state.speed * slow.multiplier
            : state.speed;
        // Slow and phase multiply together — a slow still slows a phased Phantom.
        const phase = entity.get(EnemyPhase);
        if (phase?.isPhased && state.phase) {
          effectiveSpeed *= state.phase.phaseSpeedMultiplier;
        }
        // Speed-ramp tiers multiply speed permanently (never decays); slow and
        // phase multiply on top.
        const ramp = entity.get(SpeedRamp);
        if (ramp) {
          effectiveSpeed *= getSpeedRampMultiplier(ramp.config, ramp.steps);
        }

        const path = pathWaypoints[state.pathIndex];
        const pathLength = path ? getPathLength(path) : 0;
        if (pathLength > 0) {
          // Exact distance traveled this frame — the accumulator the SpeedRampSystem reads.
          motion.speedRampDistance += effectiveSpeed * delta;
          motion.pathProgress += (effectiveSpeed * delta) / pathLength;
        }

        // Refreshed here so corner turns and mid-path spawns stay correct.
        const direction = path
          ? getPathDirection(path, motion.pathProgress)
          : { x: 1, z: 0 };
        facing.x = direction.x;
        facing.z = direction.z;

        if (isAtPathEnd(motion.pathProgress)) {
          // hasReachedEnd (hot trait) guards the one-shot end effect/removal against re-firing.
          const endPos = getPositionAlongMultiplePaths(
            pathWaypoints,
            state.pathIndex,
            1
          );
          motion.pathProgress = 1;
          position.x = endPos.x;
          position.y = endPos.y;
          position.z = endPos.z;

          // Deferred end while paused: settles on the first resumable frame.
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
    });

  for (const id of reachedEndIds) {
    onEnemyReachEnd?.(id);
  }
};
