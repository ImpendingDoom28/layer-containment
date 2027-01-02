import { Vector3 } from "three";

import { type ProjectileStateData } from "../traits/projectile";
import {
  applyHit,
  enemyStrikeWorld,
  type ProjectileSystemContext,
} from "./projectileHit";

const scratchTargetWorld = new Vector3();
/**
 * Linear (non-homing) shots advance by `speed * delta` per frame and only test
 * the frame endpoint against the hit threshold, so a fast shot (the sniper's
 * 25 u/s covers 0.83 u at 30 FPS) can step clean over the target sphere and
 * expire without ever registering a hit. Subdivide the step so no sub-step is
 * longer than the hit threshold: every crossing is then sampled inside the
 * zone, and the shot still lands on the frame its endpoint reaches the target.
 */
const LINEAR_STEP_SUBDIVISION_MAX = 0.25;

export const stepRocket = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
) => {
  const { enemiesById, delta, canHit } = ctx;
  // Ballistic arc: horizontal position eases toward the target's current position
  // (homing); height rides a parabolic lobe peaking at `arcHeight` mid-flight.
  // Sampling by normalized flight time keeps the arc deterministic (no drift).
  const targetEnemy = enemiesById.get(projectile.targetId);
  if (!targetEnemy || targetEnemy.health <= 0) {
    ctx.toRemove.push(projectile.id);
    return;
  }

  enemyStrikeWorld(targetEnemy, ctx, scratchTargetWorld);

  const prevX = projectile.currentX;
  const prevY = projectile.currentY;
  const prevZ = projectile.currentZ;

  projectile.arcT = Math.min(projectile.arcT + delta, projectile.arcFlightTime);
  const u =
    projectile.arcFlightTime > 0
      ? projectile.arcT / projectile.arcFlightTime
      : 1;
  // Linear homing on the horizontal plane…
  projectile.currentX =
    projectile.startX + (scratchTargetWorld.x - projectile.startX) * u;
  projectile.currentZ =
    projectile.startZ + (scratchTargetWorld.z - projectile.startZ) * u;
  // …with the vertical offset on a parabolic lobe (0 at launch, peak at u = 0.5, 0 at impact).
  const lobe = 4 * u * (1 - u);
  projectile.currentY =
    projectile.startY +
    (scratchTargetWorld.y - projectile.startY) * u +
    projectile.arcHeight * lobe;

  // Finite-difference velocity for orientation and the trail.
  if (delta > 1e-6) {
    projectile.velocityX = (projectile.currentX - prevX) / delta;
    projectile.velocityY = (projectile.currentY - prevY) / delta;
    projectile.velocityZ = (projectile.currentZ - prevZ) / delta;
  }

  // Homing arc: when flight time is up the rocket sits exactly on the target,
  // so the hit settles here instead of via the distance-threshold check.
  if (u >= 1) {
    if (!canHit) {
      projectile.pendingHit = true;
      return;
    }
    applyHit(projectile, targetEnemy, ctx);
    ctx.toRemove.push(projectile.id);
  }
};
export const stepLinear = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
) => {
  const { enemiesById, delta, canHit, hitThreshold } = ctx;
  const targetEnemy = enemiesById.get(projectile.targetId);

  if (!targetEnemy || targetEnemy.health <= 0) {
    ctx.toRemove.push(projectile.id);
    return;
  }

  // Subdivide the frame step so no sub-step is longer than the hit threshold:
  // a fast shot (the sniper's 25 u/s covers 0.83 u at 30 FPS) would otherwise
  // step clean over the target sphere between two endpoint samples and expire
  // without ever registering a hit. The hit settles on the first sub-step whose
  // endpoint reaches the threshold — the same frame the unsampled shot would
  // have landed on, just never skipped.
  const stepLength =
    Math.hypot(
      projectile.velocityX,
      projectile.velocityY,
      projectile.velocityZ
    ) * delta;
  const substeps = Math.max(
    1,
    Math.ceil(stepLength / Math.min(hitThreshold, LINEAR_STEP_SUBDIVISION_MAX))
  );
  const subDelta = delta / substeps;

  for (let i = 0; i < substeps; i += 1) {
    projectile.currentX += projectile.velocityX * subDelta;
    projectile.currentY += projectile.velocityY * subDelta;
    projectile.currentZ += projectile.velocityZ * subDelta;

    enemyStrikeWorld(targetEnemy, ctx, scratchTargetWorld);
    const distToTarget = Math.hypot(
      projectile.currentX - scratchTargetWorld.x,
      projectile.currentY - scratchTargetWorld.y,
      projectile.currentZ - scratchTargetWorld.z
    );

    if (distToTarget < hitThreshold) {
      // Deferred hit while paused: held at the strike point until movement resumes
      // (mirrors the enemy end-of-path gate).
      if (!canHit) {
        projectile.pendingHit = true;
        return;
      }

      applyHit(projectile, targetEnemy, ctx);
      ctx.toRemove.push(projectile.id);
      return;
    }
  }

  const distFromStart = Math.hypot(
    projectile.currentX - projectile.startX,
    projectile.currentY - projectile.startY,
    projectile.currentZ - projectile.startZ
  );

  if (distFromStart > projectile.range * 1.5) {
    ctx.toRemove.push(projectile.id);
  }
};

/** Instant beam: damage settles the frame it's fired (each pierced enemy once); the line is held for `beamDuration`. Hard-freezes with the pause clock. */
export const stepBeam = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
): void => {
  if (!ctx.canHit) return;

  if (!projectile.beamProcessed) {
    const pierceIds = projectile.pierceEnemyIds;
    if (pierceIds?.length) {
      projectile.beamProcessed = true;
      for (const enemyId of pierceIds) {
        const enemy = ctx.enemiesById.get(enemyId);
        if (enemy && enemy.health > 0) {
          applyHit(projectile, enemy, ctx);
        }
      }
    }
  }

  projectile.beamElapsedTime += ctx.delta;
  const expired =
    projectile.beamExpiresAt === undefined
      ? projectile.beamElapsedTime >= ctx.beamDuration
      : ctx.currentTime >= projectile.beamExpiresAt;
  if (expired) {
    ctx.toRemove.push(projectile.id);
  }
};
