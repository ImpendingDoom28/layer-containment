import { trait, type TraitRecord } from "koota";

import type {
  CorrupterAuraConfig,
  Enemy,
  EnemyType,
  EnemyUpgradeId,
  EnemyUpgradeStack,
  HealPulseConfig,
  HitFlashConfig,
  PhaseConfig,
  SpeedRampConfig,
  SplitConfig,
} from "../../types/game";
import type { PositionData } from "./position";

export const IsEnemy = trait();

/** The HUD boss bar watches for the first entity with this tag. */
export const IsBoss = trait();

/**
 * `requestedAt` records the killing blow's timestamp (`-1` = not yet
 * stamped); an enemy with a `deathPreburstSeconds` window is held back for
 * its anticipation before the split and burst.
 */
export const requestEnemyDeath = trait({ requestedAt: -1 });

/** Cold data: `useTrait` subscriptions are safe here. Hot fields live in `EnemyMotion`. */
export type EnemyStateData = {
  id: number;
  type: EnemyType;
  name: string;
  health: number;
  maxHealth: number;
  speed: number;
  reward: number;
  color: string;
  size: number;
  healthLoss: number;
  description?: string;
  pathIndex: number;
  upgrades: EnemyUpgradeId[];
  upgradeStacks?: EnemyUpgradeStack[];
  /** Flat HP/sec healed. */
  regenFlat?: number;
  slowResistance?: number;
  dodgeChance?: number;
  nextHealPulseAt?: number;
  healPulse?: HealPulseConfig;
  /** Splitter: death spawns 2-4 weaker zero-reward children. */
  split?: SplitConfig;
  /** Phantom: periodic invulnerability. */
  phase?: PhaseConfig;
  /** Corrupter: radius of the tower-disabling field. */
  corrupterAura?: CorrupterAuraConfig;
  /** Speed-ramp: the tier rises every N tiles of path covered. */
  speedRamp?: SpeedRampConfig;
  /** Optional GLB override; absent = the type's default model. */
  model?: { url: string; node: string };
  /** Optional hit-flash override; absent = the shared defaults. */
  hitFlash?: HitFlashConfig;
};

export const createDefaultEnemyState = (): EnemyStateData => ({
  id: 0,
  type: "basic",
  name: "",
  health: 0,
  maxHealth: 0,
  speed: 0,
  reward: 0,
  color: "",
  size: 0,
  healthLoss: 0,
  pathIndex: 0,
  upgrades: [],
});

export const EnemyState = trait(createDefaultEnemyState);

/**
 * Hot per-frame motion, SoA so the movement system mutates it in place.
 * No React hook subscribes, so per-frame changes cost nothing in the view.
 */
export const EnemyMotion = trait({
  pathProgress: 0,
  /** Guards the reach-end callback against re-firing. */
  hasReachedEnd: false,
  /**
   * Distance traveled along the path, accumulated per frame. A path-swap
   * rescales it to the new path's distance for the same progress fraction.
   * Kept on the hot trait so per-frame writes never re-render subscribers.
   */
  speedRampDistance: 0,
});

export type EnemyMotionData = TraitRecord<typeof EnemyMotion>;

export const createDefaultEnemyMotion = (): EnemyMotionData => ({
  pathProgress: 0,
  hasReachedEnd: false,
  speedRampDistance: 0,
});

/** Pure mapping from the ECS state to the domain snapshot. */
export const toEnemySnapshot = (
  state: EnemyStateData,
  motion: EnemyMotionData,
  position: PositionData
): Enemy => ({
  id: state.id,
  type: state.type,
  name: state.name,
  health: state.health,
  maxHealth: state.maxHealth,
  speed: state.speed,
  reward: state.reward,
  color: state.color,
  size: state.size,
  healthLoss: state.healthLoss,
  description: state.description,
  pathProgress: motion.pathProgress,
  pathIndex: state.pathIndex,
  x: position.x,
  z: position.z,
  upgrades: state.upgrades,
  upgradeStacks: state.upgradeStacks,
  regenFlat: state.regenFlat,
  slowResistance: state.slowResistance,
  dodgeChance: state.dodgeChance,
  nextHealPulseAt: state.nextHealPulseAt,
  healPulse: state.healPulse,
  split: state.split,
  phase: state.phase,
  corrupterAura: state.corrupterAura,
  speedRamp: state.speedRamp,
  model: state.model,
  hitFlash: state.hitFlash,
});
