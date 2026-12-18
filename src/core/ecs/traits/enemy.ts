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

/**
 * Tags a level boss (a themed enemy spawned alongside a boss wave). The HUD
 * boss bar watches for the first entity carrying this tag to show the boss's
 * name and health; it is destroyed with the boss.
 */
export const IsBoss = trait();

/**
 * Raised by damage/arrival when an enemy dies. The EnemyDeathSystem consumes
 * it — immediately for most enemies, but an enemy whose `EnemyLocomotion`
 * carries a `deathPreburstSeconds` window is held back for its squash-stretch
 * anticipation (`requestedAt` records the simulation timestamp of the killing
 * blow; `-1` = not yet stamped) before the split and the burst.
 */
export const requestEnemyDeath = trait({ requestedAt: -1 });

/**
 * Cold enemy data: changes only on discrete events (damage, slow, heal,
 * upgrades, spawn). `useTrait` subscriptions are safe on this trait.
 *
 * High-frequency motion fields (pathProgress, x, z) live in `EnemyMotion`
 * so per-frame writes do not trigger React re-renders.
 */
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
  regeneration?: number;
  slowResistance?: number;
  dodgeChance?: number;
  nextHealPulseAt?: number;
  healPulse?: HealPulseConfig;
  /** Present on the Splitter: death spawns 2-4 weaker zero-reward children. */
  split?: SplitConfig;
  /** Present on the Phantom: solid/phase cycling (periodic invulnerability). */
  phase?: PhaseConfig;
  /**
   * Present on the Corrupter: radius of the field that disables towers
   * inside it (the CorrupterAuraSystem owns the `IsDisabled` tags).
   */
  corrupterAura?: CorrupterAuraConfig;
  /**
   * Present on speed-ramp enemies: the rule set the SpeedRampSystem reads
   * (the speed tier permanently rises every N tiles of path covered).
   */
  speedRamp?: SpeedRampConfig;
  /**
   * Optional GLB override for this enemy's body (the level boss carries its
   * own; absent = the type's default model from `ENEMY_MODELS`).
   */
  model?: { url: string; node: string };
  /**
   * Optional hit-flash tuning (the generic per-enemy flash override; the level
   * boss can carry its own on top of the type's). Absent = the shared defaults.
   */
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
 * Hot per-frame enemy motion, written by the EnemyMovementSystem and read
 * by the Enemy render component and the snapshot selectors.
 *
 * SoA (schema) so the movement system can mutate it in place without
 * allocating objects per enemy per frame. No React hook subscribes to this
 * trait, so its per-frame change events cost nothing in the view layer.
 *
 * The world position lives in the generic `Position` trait (see
 * traits/position.ts), which is also written per frame.
 */
export const EnemyMotion = trait({
  pathProgress: 0,
  /**
   * Simulation timestamp of the last regeneration tick. `-1` means "no
   * baseline yet": the first movement pass sets it to the current
   * simulation time without healing (a `0` baseline would credit a
   * mid-game spawn with healing for all time before it spawned).
   */
  lastRegenTick: -1,
  /** Guards the reach-end effect/callback against re-firing each frame. */
  hasReachedEnd: false,
  /**
   * Distance (world units) traveled along the enemy's own path since it
   * spawned, accumulated per frame by the movement system (the only system
   * that moves enemies, so the accumulator is exact: a frozen enemy advances
   * it not at all, and a path-swap rescales it to the new path's distance
   * for the same progress fraction instead of counting the re-assignment as
   * travel). The SpeedRampSystem reads it as the basis of its step counter.
   * Kept on this hot trait (not on the cold `SpeedRamp`) so per-frame writes
   * never re-render its subscribers; only ramp tiers touch the cold trait.
   */
  speedRampDistance: 0,
});

export type EnemyMotionData = TraitRecord<typeof EnemyMotion>;

export const createDefaultEnemyMotion = (): EnemyMotionData => ({
  pathProgress: 0,
  lastRegenTick: -1,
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
  regeneration: state.regeneration,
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
