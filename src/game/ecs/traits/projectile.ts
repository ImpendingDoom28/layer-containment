import { trait } from "koota";

import type { ProjectileType, TowerType } from "../../types/game";

/** Tag: the entity is a live projectile in flight. */
export const IsProjectile = trait();

/** The projectile's full simulation state as one AoS trait. `chainQueue` holds
 * the chain lightning's remaining hops; `pierceEnemyIds` is the beam's set of
 * pierced enemies (each hit once, guarded by `beamProcessed`). */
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
  /** Beam only: seconds the beam line has been displayed. */
  beamElapsedTime: number;
  /** Absolute simulation deadline for beams that hold a tower's aim. */
  beamExpiresAt?: number;
  /** Beam only: the pierce set has already been settled. */
  beamProcessed: boolean;
  /** Set when the projectile crossed the hit threshold while paused; held at
   * the strike point until movement resumes. */
  pendingHit: boolean;
  /** Chain bolts only: set when the head reaches the last enemy — the bolt
   * stops and holds a pure-visual end flash. */
  finalFlash: boolean;
  /** Frames the end flash has already played. */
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
