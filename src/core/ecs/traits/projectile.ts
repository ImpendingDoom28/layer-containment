import { trait } from "koota";

import type { ProjectileType, TowerType } from "../../types/game";

/**
 * Tag: the entity is a live projectile in flight (spawned by the tower
 * combat system, stepped by the projectile system, removed on impact or
 * range expiry). The view layer's instanced pools key their per-entity
 * slots off it.
 */
export const IsProjectile = trait();

/**
 * The projectile's full simulation state, as one AoS trait: the projectile
 * system mutates it in place every frame (the same pattern the tower's
 * `TurretYaw` uses), and the view reads the hot fields (current position,
 * velocity) to drive its instanced pools. The visual pool slots (mesh
 * index, trail slot, carried light, arc slot) are view-side state keyed by
 * the projectile's domain id — they are not part of the simulation.
 *
 * `chainQueue` holds the chain lightning's remaining hops (the primary
 * target is `targetId`); each hop re-aims the bolt and applies its damage
 * when the bolt reaches that enemy. `pierceEnemyIds` is the beam's set of
 * enemies the piercing ray passes through (each is hit exactly once,
 * guarded by `beamProcessed`).
 */
export type ProjectileStateData = {
  id: number;
  towerId: number;
  towerType: TowerType;
  projectileType: ProjectileType;
  startX: number;
  startY: number;
  startZ: number;
  currentX: number;
  currentY: number;
  currentZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetId: number;
  velocityX: number;
  velocityY: number;
  velocityZ: number;
  damage: number;
  speed: number;
  range: number;
  color: string;
  slowAmount?: number;
  slowDuration?: number;
  aoeRadius?: number;
  maxPierce?: number;
  pierceEnemyIds?: number[];
  chainQueue?: Array<{ enemyId: number; damage: number }>;
  /** Beam only: seconds the beam line has been displayed (it vanishes at `beamDuration`). */
  beamElapsedTime: number;
  /** Beam only: the pierce set has already been settled. */
  beamProcessed: boolean;
  /**
   * Set when the projectile crossed the hit threshold while paused (hits
   * deferred). It is held at the strike point — no further movement or
   * range expiry — until movement resumes, so the deferred hit is always
   * settled exactly once instead of being lost to overshoot or cleanup.
   */
  pendingHit: boolean;
  /**
   * Chain bolts only: set when the head reaches the last enemy in the chain —
   * the bolt stops, the whole channel holds a short bright end flash, and it
   * is removed when the flash plays out (damage is already settled, so the
   * flash is pure visual).
   */
  finalFlash: boolean;
  /** Frames the end flash has already played (the flash's removal clock). */
  finalFlashAge: number;
  /** BRL rocket arc state: elapsed flight time, total flight time, lobe height. */
  arcT: number;
  arcFlightTime: number;
  arcHeight: number;
};

export const createDefaultProjectileState = (): ProjectileStateData => ({
  id: 0,
  towerId: 0,
  towerType: "basic",
  projectileType: "single",
  startX: 0,
  startY: 0,
  startZ: 0,
  currentX: 0,
  currentY: 0,
  currentZ: 0,
  targetX: 0,
  targetY: 0,
  targetZ: 0,
  targetId: 0,
  velocityX: 0,
  velocityY: 0,
  velocityZ: 0,
  damage: 0,
  speed: 0,
  range: 0,
  color: "",
  beamElapsedTime: 0,
  beamProcessed: false,
  pendingHit: false,
  finalFlash: false,
  finalFlashAge: 0,
  arcT: 0,
  arcFlightTime: 0,
  arcHeight: 0,
});

export const ProjectileState = trait(createDefaultProjectileState);