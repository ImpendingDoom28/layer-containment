import { Vector3 } from "three";

import type { Enemy } from "../../types/game";
import { type ProjectileStateData } from "../traits/projectile";
import {
  applyHit,
  enemyStrikeWorld,
  type ProjectileSystemContext,
} from "./projectileHit";

export const PROJECTILE_FINAL_FLASH_FRAMES = 8;

const scratchTargetWorld = new Vector3();
const scratchStruckWorld = new Vector3();
const scratchNextWorld = new Vector3();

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

/** Chain bolt hop: re-aim at the next queued enemy, re-anchor on the struck one. False when the queue is empty or the next enemy is gone. */
export const tryContinueChainBoltAfterHit = (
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

export const stepChain = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
) => {
  const { enemiesById, hitThreshold, canHit } = ctx;
  if (projectile.finalFlash) {
    if (++projectile.finalFlashAge > PROJECTILE_FINAL_FLASH_FRAMES)
      ctx.toRemove.push(projectile.id);
    return;
  }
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
};
