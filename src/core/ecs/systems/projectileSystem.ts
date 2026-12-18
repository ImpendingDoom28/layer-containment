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

// The projectile query, cached at module scope (the README's `cacheQuery`
// pattern): it runs every frame over every in-flight projectile (the sim
// steps them, the view's instanced pool reads them), and the cached ref skips
// the per-call query hashing. Exported so the view layer reuses the same ref.
export const projectileQuery = cacheQuery(IsProjectile, ProjectileState);

/**
 * The projectile simulation: steps every in-flight projectile (straight
 * flight, the rocket's ballistic arc, the chain bolt's homing chase),
 * settles its hit (damage, slow, area damage), and removes it on impact or
 * range expiry. The visual side (instanced meshes, trails, the chain arc
 * channel and its carried light) is the view layer's job — it reads the
 * projectile entities' state each frame and drives its pools.
 *
 * The hit settlement is the old `useProjectileSystem.onProjectileHit`:
 * beam/chain damage the target directly, AoE/rocket damage every enemy in
 * the blast, single damage plus the slow tower's slow. Each hit raises the
 * `projectileHitReceipt` (and, for the blast kinds, the
 * `projectileExplosionReceipt`) the event sink drains onto the bus.
 *
 * `beamDuration` is the lifetime of the instant beam line (the view's beam
 * mesh holds it for that long); the chain bolt's end flash is a fixed number
 * of frames (the view's arc channel brightens for it).
 */
export type ProjectileSystemConfig = {
  /** World distance at which a projectile counts as having reached its target. */
  hitThreshold: number;
  /** Seconds the instant beam line is displayed before it vanishes. */
  beamDuration: number;
};

export const PROJECTILE_FINAL_FLASH_FRAMES = 8;

const scratchTargetWorld = new Vector3();
const scratchStruckWorld = new Vector3();
const scratchNextWorld = new Vector3();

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

/**
 * The world position of an enemy's strike point: its flat position lifted
 * along the planet normal by the path's height plus its size (the old
 * view-side combat point mapping).
 */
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
    // Only AoE / the BRL rocket need the full snapshot array; allocate it
    // lazily so the far more common single/beam/chain hits don't allocate
    // per hit.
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

  // The blast radius and tower color: the rocket's impact FX (the
  // ground-blast ring) reads both off the hit receipt to size and tint the
  // area of effect. The sink emits `PROJECTILE_HIT` from it.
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
    // The detonation itself (not the single-target hit that triggers it):
    // the micro camera punch listens to this and kicks toward the blast.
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

/**
 * Chain bolt hop: the bolt reaches the next enemy in its queue — re-aim at
 * it, carry the hop's damage, and re-anchor the bolt on the enemy just
 * struck. Returns false when the queue is empty or the next enemy is gone
 * (the bolt then holds its end flash instead).
 */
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

/**
 * Arc-lightning chase for chain bolts: the bolt re-aims every frame at the
 * *current* target world position and closes in at its full (slow)
 * projectile speed, clamped to land exactly on the enemy — so it creeps
 * after a moving enemy instead of zipping to where the enemy was when it
 * fired, at a constant speed from the tower all the way through the chain
 * (no keep-a-gap stop that would make the bolt pulse between hops).
 */
const stepChainBoltHoming = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
): void => {
  const { delta, enemiesById } = ctx;

  // The head reached the last enemy in the chain: no more travel — the bolt
  // holds its end flash (handled by the caller) until it is removed.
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
    // The bolt keeps its full speed the whole way (the slow `projectileSpeed`
    // from the tower config) and the step is clamped to the target, so the
    // head lands exactly on the enemy: the hit settles on that same frame
    // (see the step below) and the chain continues from there. No
    // keep-a-gap stop between enemies — that pause plus the follow-up jump
    // onto the struck enemy read as the bolt pulsing speed with every hop.
    const closeBy = projectile.speed * delta;
    const s = Math.min(1, closeBy / distance);
    projectile.currentX += dx * s;
    projectile.currentY += dy * s;
    projectile.currentZ += dz * s;
    // Store the real velocity (speed along the aim), not the frame
    // displacement.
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

  // A projectile that crossed the hit threshold while paused is held at its
  // strike point: no movement, no range expiry — only settlement once hits
  // are live again (or cleanup if its target died in the meantime).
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
      // Final strike settled while paused: hold the end flash (same as the
      // live path) before the bolt vanishes.
      projectile.pendingHit = false;
      projectile.finalFlash = true;
      return;
    }

    ctx.toRemove.push(projectile.id);
    return;
  }

  // Chain bolts whose head reached the last enemy in the chain: held at the
  // final strike — no movement, no range expiry — the whole channel holds its
  // end flash and the bolt vanishes when the flash plays out (damage is
  // already settled, so the flash is pure visual).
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
    // Arc lightning: the bolt chases its target instead of flying the
    // launch-time vector, so a moving enemy is actually hit (the old
    // straight-line flight would pass it by). The chase re-aims at the
    // target's live world position every frame and closes in at full speed.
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

      // The head reached the last enemy in the chain: settle the end flash —
      // the whole channel brightens, and the bolt vanishes when the flash
      // plays out.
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
    // BRL rocket: a ballistic arc. The horizontal position eases from the
    // launch tube toward the target's *current* position (the rocket homes,
    // so it lands on a moving enemy), and the height rides a parabolic lobe —
    // rising to `arcHeight` at the midpoint and falling back to the target's
    // height at the end. Sampling by normalized flight time makes the arc
    // deterministic (no integration drift) and it always ends at the target,
    // where the hit threshold settles the impact.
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
    // …with the vertical offset on a parabolic lobe (0 at launch, peak at
    // u = 0.5, back to 0 at impact) so the rocket climbs and then drops in on
    // the target.
    const lobe = 4 * u * (1 - u);
    projectile.currentY =
      projectile.startY +
      (scratchTargetWorld.y - projectile.startY) * u +
      projectile.arcHeight * lobe;

    // Velocity for orientation and the trail (finite difference; the nose
    // points along the travel, so the rocket tilts over its apex and
    // nose-dives into the impact).
    if (delta > 1e-6) {
      projectile.velocityX = (projectile.currentX - prevX) / delta;
      projectile.velocityY = (projectile.currentY - prevY) / delta;
      projectile.velocityZ = (projectile.currentZ - prevZ) / delta;
    }

    // The arc is homing, so when the flight time is up the rocket sits
    // exactly on the target: settle the hit here (the horizontal homing
    // replaces the distance-threshold check straight projectiles use).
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

  projectile.currentX += projectile.velocityX * delta;
  projectile.currentY += projectile.velocityY * delta;
  projectile.currentZ += projectile.velocityZ * delta;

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
    // Deferred hit while paused: the projectile has arrived but deals no
    // damage until movement resumes, mirroring the enemy end-of-path gate.
    // The flag holds it at this strike point (no further movement or range
    // expiry), so the settlement is guaranteed on the first resumable frame.
    if (!canHit) {
      projectile.pendingHit = true;
      return;
    }

    applyHit(projectile, targetEnemy, ctx);
    ctx.toRemove.push(projectile.id);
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
};

/**
 * The instant beam: its damage is settled the frame it is fired (every enemy
 * the piercing ray passes through, exactly once), and the beam line is held
 * for `beamDuration` before it vanishes. Beams hard-freeze with the pause
 * clock rather than dilating.
 */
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

/**
 * Steps every projectile in the world. Pure system: reads the level's static
 * data (the planet radius, the path waypoints) from the `IsLevel` entity and
 * the enemies from the registry, writes the projectile entities' state, and
 * raises the hit / explosion receipts. The view layer reads the projectile
 * entities to drive its instanced pools (it never steps them).
 */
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

  // The removals are drained in one sweep per frame (not one per projectile).
  for (const id of toRemove) {
    actions.removeProjectile(id);
  }
  toRemove.length = 0;
};
