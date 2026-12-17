import { createActions, type Entity } from "koota";

import type { ChainAdditionalHit } from "../../chainLightning";
import type { ProjectileType, TowerType } from "../../types/game";
import {
  IsProjectile,
  ProjectileState,
  type ProjectileStateData,
} from "../traits/projectile";

/**
 * Everything the tower combat system knows at the moment of firing. The
 * projectile system derives the flight state (velocity, arc parameters) from
 * it on spawn; the view layer's pool slots are view-side and never passed in.
 * The `id` comes from the session's projectile id counter (the same one the
 * level load's `ensureProjectileIdAtLeast` guards).
 */
export type ProjectileSpawnParams = {
  id: number;
  towerId: number;
  towerType: TowerType;
  projectileType: ProjectileType;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetId: number;
  damage: number;
  speed: number;
  range: number;
  color: string;
  slowAmount?: number;
  slowDuration?: number;
  aoeRadius?: number;
  maxPierce?: number;
  pierceEnemyIds?: number[];
  /** Chain lightning: ordered extra hops; each hop applies when the bolt reaches that enemy. */
  chainAdditionalHits?: ChainAdditionalHit[];
};

/**
 * Rocket arc tuning (the ballistic lobe): the lobe's peak height above the
 * launch→target line and the flight time are derived here — the same formulas
 * the old view-side fire path used, so the arc reads identically. The flight
 * time was tuned for a nominal rocket speed of 10 and is scaled by
 * `REFERENCE_SPEED / speed` so the configured projectileSpeed controls how
 * long the arc takes (lower speed = slower artillery).
 */
const ROCKET_REFERENCE_SPEED = 10;
const ROCKET_MIN_ARC_HEIGHT = 0.9;
const ROCKET_ARC_HEIGHT_RATIO = 0.18;

const rocketArcHeight = (horizontalDistance: number): number =>
  Math.max(ROCKET_MIN_ARC_HEIGHT, horizontalDistance * ROCKET_ARC_HEIGHT_RATIO);

const rocketFlightTime = (
  horizontalDistance: number,
  speed: number
): number =>
  (0.35 + Math.min(0.5, horizontalDistance * 0.075)) *
  (ROCKET_REFERENCE_SPEED / Math.max(0.1, speed));

const paramsToState = (params: ProjectileSpawnParams): ProjectileStateData => {
  const dx = params.targetX - params.startX;
  const dy = params.targetY - params.startY;
  const dz = params.targetZ - params.startZ;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz);

  // Straight-line flight for every projectile kind; the rocket's launch
  // velocity (the lobe's slope at u = 0) replaces it below so the nose points
  // along the arc from the very first frame.
  let velocityX = length > 0 ? (dx / length) * params.speed : 0;
  let velocityY = length > 0 ? (dy / length) * params.speed : 0;
  let velocityZ = length > 0 ? (dz / length) * params.speed : 0;

  const isRocket = params.projectileType === "rocket";
  const isChain = params.projectileType === "chain";
  const horizontalDistance = Math.hypot(dx, dz);
  const arcHeight = isRocket ? rocketArcHeight(horizontalDistance) : 0;
  const flightTime = isRocket
    ? rocketFlightTime(horizontalDistance, params.speed)
    : 0;
  if (isRocket) {
    velocityX = dx / flightTime;
    velocityY = dy / flightTime + (4 * arcHeight) / flightTime;
    velocityZ = dz / flightTime;
  }

  return {
    id: params.id,
    towerId: params.towerId,
    towerType: params.towerType,
    projectileType: params.projectileType,
    startX: params.startX,
    startY: params.startY,
    startZ: params.startZ,
    currentX: params.startX,
    currentY: params.startY,
    currentZ: params.startZ,
    targetX: params.targetX,
    targetY: params.targetY,
    targetZ: params.targetZ,
    targetId: params.targetId,
    velocityX,
    velocityY,
    velocityZ,
    damage: params.damage,
    speed: params.speed,
    range: params.range,
    color: params.color,
    slowAmount: params.slowAmount,
    slowDuration: params.slowDuration,
    aoeRadius: params.aoeRadius,
    maxPierce: params.maxPierce,
    pierceEnemyIds: params.pierceEnemyIds,
    chainQueue: isChain ? [...(params.chainAdditionalHits ?? [])] : undefined,
    beamElapsedTime: 0,
    beamProcessed: false,
    pendingHit: false,
    finalFlash: false,
    finalFlashAge: 0,
    arcT: 0,
    arcFlightTime: flightTime,
    arcHeight,
  };
};

/**
 * Projectile domain actions. The projectile entities are keyed by their
 * domain id (the session's projectile id counter) in a per-module registry —
 * the same pattern as the enemy domain — so the combat system, the sim
 * system, and the view layer all resolve a projectile by id.
 */
export const projectileActions = createActions((world) => {
  /** Projectile id → entity registry; internal to the projectile domain. */
  const projectileEntitiesById = new Map<number, Entity>();

  return {
    spawnProjectile: (params: ProjectileSpawnParams): number => {
      // A re-used id (a run restart) replaces the old entity, like the enemy
      // domain's re-spawn.
      const existing = projectileEntitiesById.get(params.id);
      if (existing) existing.destroy();

      const entity = world.spawn(IsProjectile, ProjectileState);
      entity.set(ProjectileState, paramsToState(params));
      projectileEntitiesById.set(params.id, entity);
      return params.id;
    },

    getProjectile: (projectileId: number): ProjectileStateData | undefined =>
      projectileEntitiesById.get(projectileId)?.get(ProjectileState),

    removeProjectile: (projectileId: number): boolean => {
      const entity = projectileEntitiesById.get(projectileId);
      if (!entity) return false;
      projectileEntitiesById.delete(projectileId);
      entity.destroy();
      return true;
    },

    clearProjectiles: (): void => {
      for (const entity of projectileEntitiesById.values()) {
        entity.destroy();
      }
      projectileEntitiesById.clear();
    },
  };
});
