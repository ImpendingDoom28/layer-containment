import { cacheQuery, type World } from "koota";
import { Vector3 } from "three";

import { findEnemiesInRange } from "../../../utils/mathUtils";
import { getPositionAlongMultiplePaths } from "../../../utils/pathUtils";
import { flatCombatPointToWorldPosition } from "../../../utils/planetSurfaceMapping";
import type { Enemy, PathWaypoint } from "../../types/game";
import { enemyActions } from "../actions/enemyActions";
import { projectileActions } from "../actions/projectileActions";
import { refreshEnemyRegistry } from "../selectors/enemySnapshots";
import { getLevel } from "../selectors/level";
import {
  projectileExplosionReceipt,
  projectileHitReceipt,
} from "../traits/event";
import {
  IsProjectile,
  ProjectileState,
  type ProjectileStateData,
} from "../traits/projectile";

// Cached at module scope to skip the per-call query hashing; exported so the view layer reuses the same ref.
export const projectileQuery = cacheQuery(IsProjectile, ProjectileState);

/** Steps every in-flight projectile and settles its hit; the visual side (pools, trails, chain arc) is the view layer's job. */
export type ProjectileSystemConfig = {
  /** World distance at which a projectile counts as reaching its target. */
  hitThreshold: number;
  /** Seconds the instant beam line is displayed before vanishing. */
  beamDuration: number;
};

export const PROJECTILE_FINAL_FLASH_FRAMES = 8;

const scratchTargetWorld = new Vector3();
const scratchStruckWorld = new Vector3();
const scratchNextWorld = new Vector3();

/**
 * Linear (non-homing) shots advance by `speed * delta` per frame and only test
 * the frame endpoint against the hit threshold, so a fast shot (the sniper's
 * 25 u/s covers 0.83 u at 30 FPS) can step clean over the target sphere and
 * expire without ever registering a hit. Subdivide the step so no sub-step is
 * longer than the hit threshold: every crossing is then sampled inside the
 * zone, and the shot still lands on the frame its endpoint reaches the target.
 */
const LINEAR_STEP_SUBDIVISION_MAX = 0.25;

type ProjectileSystemContext = {
  world: World;
  delta: number;
  currentTime: number;
  /** True while movement resolves (not paused); hits defer while false. */
  canHit: boolean;
  enemiesById: Map<number, Enemy>;
  planetRadius: number;
  pathWaypoints: PathWaypoint[][];
  hitThreshold: number;
  beamDuration: number;
  toRemove: number[];
};

const setBoltVelocityTowards = (
  projectile: ProjectileStateData,
  endX: number,
  endY: number,
  endZ: number
): void => {
  const dx = endX - projectile.currentX;
  const dy = endY - projectile.currentY;
  const dz = endZ - projectile.currentZ;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (length > 1e-6) {
    projectile.velocityX = (dx / length) * projectile.speed;
    projectile.velocityY = (dy / length) * projectile.speed;
    projectile.velocityZ = (dz / length) * projectile.speed;
  } else {
    projectile.velocityX = 0;
    projectile.velocityY = 0;
    projectile.velocityZ = 0;
  }
};

/** Enemy strike point: flat position lifted along the planet normal by path height + size. */
const enemyStrikeWorld = (
  enemy: Enemy,
  ctx: ProjectileSystemContext,
  out: Vector3
): Vector3 => {
  const pathPos = getPositionAlongMultiplePaths(
    ctx.pathWaypoints,
    enemy.pathIndex,
    enemy.pathProgress
  );
  return flatCombatPointToWorldPosition(
    enemy.x,
    enemy.z,
    pathPos.y + enemy.size,
    ctx.planetRadius,
    out
  );
};

const applyHit = (
  projectile: ProjectileStateData,
  targetEnemy: Enemy,
  ctx: ProjectileSystemContext
): void => {
  const { world } = ctx;
  const actions = enemyActions(world);
  const source = { towerType: projectile.towerType };

  if (
    (projectile.projectileType === "aoe" ||
      projectile.projectileType === "rocket") &&
    projectile.aoeRadius
  ) {
    // Allocated lazily: only AoE/rocket need the full snapshot array.
    const enemies = ctx.enemiesById.size
      ? Array.from(ctx.enemiesById.values())
      : [];
    const enemiesInRange = findEnemiesInRange(
      enemies,
      targetEnemy.x,
      targetEnemy.z,
      projectile.aoeRadius
    );
    enemiesInRange.forEach((enemy) => {
      actions.damageEnemy(enemy.id, projectile.damage, source);
    });
  } else {
    actions.damageEnemy(targetEnemy.id, projectile.damage, source);

    if (
      projectile.projectileType === "single" &&
      projectile.towerType === "slow" &&
      projectile.slowAmount &&
      projectile.slowDuration
    ) {
      actions.slowEnemy(
        targetEnemy.id,
        projectile.slowAmount,
        projectile.slowDuration,
        ctx.currentTime
      );
    }
  }

  // The sink emits `PROJECTILE_HIT` from this; the rocket impact FX sizes/tints
  // the blast ring from `aoeRadius` and `color`.
  world.spawn(
    projectileHitReceipt({
      projectileId: projectile.id,
      enemyId: targetEnemy.id,
      projectileType: projectile.projectileType,
      towerType: projectile.towerType,
      aoeRadius: projectile.aoeRadius,
      color: projectile.color,
      worldPosition: {
        x: targetEnemy.x,
        y: targetEnemy.size / 2,
        z: targetEnemy.z,
      },
    })
  );
  if (
    (projectile.projectileType === "aoe" ||
      projectile.projectileType === "rocket") &&
    projectile.aoeRadius
  ) {
    // The detonation itself (not the triggering hit); the micro camera punch kicks toward the blast.
    world.spawn(
      projectileExplosionReceipt({
        projectileId: projectile.id,
        towerType: projectile.towerType,
        worldPosition: {
          x: targetEnemy.x,
          y: 0,
          z: targetEnemy.z,
        },
      })
    );
  }
};

/** Chain bolt hop: re-aim at the next queued enemy, re-anchor on the struck one. False when the queue is empty or the next enemy is gone. */
const tryContinueChainBoltAfterHit = (
  projectile: ProjectileStateData,
  struckEnemy: Enemy,
  ctx: ProjectileSystemContext
): boolean => {
  if (!projectile.chainQueue?.length) return false;
  const nextHop = projectile.chainQueue.shift()!;
  const nextEnemy = ctx.enemiesById.get(nextHop.enemyId);
  if (!nextEnemy || nextEnemy.health <= 0) return false;

  enemyStrikeWorld(struckEnemy, ctx, scratchStruckWorld);
  projectile.targetId = nextHop.enemyId;
  projectile.damage = nextHop.damage;
  projectile.currentX = scratchStruckWorld.x;
  projectile.currentY = scratchStruckWorld.y;
  projectile.currentZ = scratchStruckWorld.z;
  projectile.startX = scratchStruckWorld.x;
  projectile.startY = scratchStruckWorld.y;
  projectile.startZ = scratchStruckWorld.z;

  enemyStrikeWorld(nextEnemy, ctx, scratchNextWorld);
  projectile.targetX = scratchNextWorld.x;
  projectile.targetY = scratchNextWorld.y;
  projectile.targetZ = scratchNextWorld.z;
  setBoltVelocityTowards(
    projectile,
    scratchNextWorld.x,
    scratchNextWorld.y,
    scratchNextWorld.z
  );
  return true;
};

/** Chain bolt homing: re-aims at the target's current position at full speed, clamped to land exactly on it (no keep-a-gap stop, which would make the bolt pulse). */
const stepChainBoltHoming = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
): void => {
  const { delta, enemiesById } = ctx;

  // Head reached the last enemy: hold the end flash until removal.
  if (projectile.finalFlash) return;

  const targetEnemy = enemiesById.get(projectile.targetId);
  if (!targetEnemy || targetEnemy.health <= 0) {
    ctx.toRemove.push(projectile.id);
    return;
  }

  enemyStrikeWorld(targetEnemy, ctx, scratchTargetWorld);

  const dx = scratchTargetWorld.x - projectile.currentX;
  const dy = scratchTargetWorld.y - projectile.currentY;
  const dz = scratchTargetWorld.z - projectile.currentZ;
  const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (distance > 1e-6) {
    // Full speed, clamped to the target so the head lands exactly on it and the
    // hit settles that frame. No keep-a-gap stop — that plus the re-anchor jump
    // read as the bolt pulsing speed with every hop.
    const closeBy = projectile.speed * delta;
    const s = Math.min(1, closeBy / distance);
    projectile.currentX += dx * s;
    projectile.currentY += dy * s;
    projectile.currentZ += dz * s;
    // Real velocity (speed along the aim), not the frame displacement.
    projectile.velocityX = (dx / distance) * projectile.speed;
    projectile.velocityY = (dy / distance) * projectile.speed;
    projectile.velocityZ = (dz / distance) * projectile.speed;
  }
};

const stepProjectile = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
): void => {
  const { delta, enemiesById, hitThreshold, canHit } = ctx;

  // Pending hit (crossed the threshold while paused): held at its strike point —
  // no movement or range expiry — until hits are live again.
  if (projectile.pendingHit) {
    const pendingTarget = enemiesById.get(projectile.targetId);
    if (!pendingTarget || pendingTarget.health <= 0) {
      ctx.toRemove.push(projectile.id);
      return;
    }
    if (!canHit) return;

    applyHit(projectile, pendingTarget, ctx);

    if (
      projectile.projectileType === "chain" &&
      tryContinueChainBoltAfterHit(projectile, pendingTarget, ctx)
    ) {
      projectile.pendingHit = false;
      return;
    }

    if (projectile.projectileType === "chain") {
      // Final strike settled while paused: hold the end flash before vanishing.
      projectile.pendingHit = false;
      projectile.finalFlash = true;
      return;
    }

    ctx.toRemove.push(projectile.id);
    return;
  }

  // Chain bolts at the final strike: no movement or range expiry; the end flash
  // is pure visual (damage already settled) and the bolt vanishes when it plays out.
  if (projectile.projectileType === "chain" && projectile.finalFlash) {
    projectile.finalFlashAge += 1;
    const finalTarget = enemiesById.get(projectile.targetId);
    if (!finalTarget || finalTarget.health <= 0) {
      if (projectile.finalFlashAge > PROJECTILE_FINAL_FLASH_FRAMES) {
        ctx.toRemove.push(projectile.id);
      }
      return;
    }
    if (projectile.finalFlashAge > PROJECTILE_FINAL_FLASH_FRAMES) {
      ctx.toRemove.push(projectile.id);
    }
    return;
  }

  if (projectile.projectileType === "chain") {
    // Chase the target instead of flying the launch-time vector, so moving enemies are actually hit.
    stepChainBoltHoming(projectile, ctx);

    const targetEnemy = enemiesById.get(projectile.targetId);
    if (!targetEnemy || targetEnemy.health <= 0) {
      ctx.toRemove.push(projectile.id);
      return;
    }

    enemyStrikeWorld(targetEnemy, ctx, scratchTargetWorld);
    const distToTarget = Math.hypot(
      projectile.currentX - scratchTargetWorld.x,
      projectile.currentY - scratchTargetWorld.y,
      projectile.currentZ - scratchTargetWorld.z
    );

    if (distToTarget < hitThreshold) {
      if (!canHit) {
        projectile.pendingHit = true;
        return;
      }

      applyHit(projectile, targetEnemy, ctx);

      if (tryContinueChainBoltAfterHit(projectile, targetEnemy, ctx)) {
        return;
      }

      // Head reached the last enemy: settle the end flash; bolt vanishes when it plays out.
      projectile.finalFlash = true;
      return;
    }

    const distFromStart = Math.hypot(
      projectile.currentX - projectile.startX,
      projectile.currentY - projectile.startY,
      projectile.currentZ - projectile.startZ
    );
    if (distFromStart > projectile.range * 1.5) {
      ctx.toRemove.push(projectile.id);
    }
    return;
  }

  if (projectile.projectileType === "rocket") {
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

    projectile.arcT = Math.min(
      projectile.arcT + delta,
      projectile.arcFlightTime
    );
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
    return;
  }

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
    Math.hypot(projectile.velocityX, projectile.velocityY, projectile.velocityZ) *
    delta;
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
const stepBeam = (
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
  if (projectile.beamElapsedTime >= ctx.beamDuration) {
    ctx.toRemove.push(projectile.id);
  }
};

/** Steps every projectile: reads level statics and the enemy registry, writes projectile state, raises hit/explosion receipts. The view layer never steps them. */
export const runProjectiles = (
  world: World,
  frame: {
    deltaSeconds: number;
    simulationTimeSeconds: number;
    canResolveGameplay: boolean;
  },
  config: ProjectileSystemConfig
): void => {
  const level = getLevel(world);
  if (!level) return;

  const toRemove: number[] = [];
  const ctx: ProjectileSystemContext = {
    world,
    delta: frame.deltaSeconds,
    currentTime: frame.simulationTimeSeconds,
    canHit: frame.canResolveGameplay,
    enemiesById: refreshEnemyRegistry(world),
    planetRadius: level.radius,
    pathWaypoints: level.pathWaypoints,
    hitThreshold: config.hitThreshold,
    beamDuration: config.beamDuration,
    toRemove,
  };

  const actions = projectileActions(world);
  world.query(projectileQuery).updateEach(([state]) => {
    if (state.projectileType === "beam") {
      stepBeam(state, ctx);
    } else {
      stepProjectile(state, ctx);
    }
  });

  // Removals drained in one sweep per frame.
  for (const id of toRemove) {
    actions.removeProjectile(id);
  }
  toRemove.length = 0;
};
