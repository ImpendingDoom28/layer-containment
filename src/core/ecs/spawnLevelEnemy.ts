import type { World } from "koota";

import { getPositionAlongMultiplePaths } from "../../utils/pathUtils";
import { getUpgradeStacks } from "../../utils/upgradeStacks";
import {
  getStackTierForEnemy,
  getTieredUpgradeEffect,
  getTotalRewardMultiplierFromStack,
  getUniqueUpgradeIdsInStackOrder,
} from "../../utils/enemyUpgradeTierEffects";
import {
  GameConfigEnemyTypes,
  GameConfigEnemyUpgrades,
} from "./traits/gameConfig";
import { getLevel } from "./selectors/level";
import type {
  Enemy,
  EnemyConfig,
  EnemyType,
  EnemyUpgradeId,
} from "../types/game";
import { enemyActions } from "./actions/enemyActions";
import { IsBoss } from "./traits/enemy";
import { PathSwap } from "./traits/pathSwap";

/**
 * Base-stat overrides for a spawn. Lets a caller (the boss) keep an enemy
 * type's model/behavior but start from its own base stats — the upgrade stack
 * is still applied additively on top, exactly like a regular enemy.
 */
export type SpawnLevelEnemyOverrides = Partial<
  Pick<
    EnemyConfig,
    | "health"
    | "speed"
    | "size"
    | "healthLoss"
    | "reward"
  | "name"
  | "color"
  | "phase"
  | "speedRamp"
  | "model"
  | "hitFlash"
  >
> & {
  /** Tags the spawned entity with `IsBoss` (the HUD boss bar watches for it). */
  isBoss?: boolean;
  /**
   * Grants the spawned enemy the generic `PathSwap` ability: one-shot rules
   * re-assigning it onto `targetPathIndex` (keeping its `pathProgress`) as its
   * `pathProgress` crosses each rule's `atProgress`. Absent = no path-swap.
   * The Sector 2 "Ferryman" boss uses this to cross the front.
   */
  pathSwap?: {
    swaps: { atProgress: number; targetPathIndex: number }[];
  };
};

export const spawnLevelEnemy = (
  world: World,
  getNextEnemyId: () => number,
  enemyType: EnemyType,
  applyUpgrades: EnemyUpgradeId[] = [],
  forcedPathIndex?: number,
  overrides?: SpawnLevelEnemyOverrides
): Enemy | null => {
  // The level's paths come from the `IsLevel` entity; the enemy type/upgrade
  // config is the game config, published on the world (the simulation reads
  // it from there instead of the game store).
  const enemyTypes = world.get(GameConfigEnemyTypes) ?? null;
  const enemyUpgrades = world.get(GameConfigEnemyUpgrades) ?? null;
  const level = getLevel(world);
  if (!level) return null;
  const pathWaypoints = level.pathWaypoints;
  const enemyConfig = enemyTypes?.[enemyType];
  if (!enemyConfig || pathWaypoints.length === 0) return null;

  const pathIndex =
    forcedPathIndex !== undefined &&
    forcedPathIndex >= 0 &&
    forcedPathIndex < pathWaypoints.length
      ? forcedPathIndex
      : Math.floor(Math.random() * pathWaypoints.length);
  const startPosition = getPositionAlongMultiplePaths(
    pathWaypoints,
    pathIndex,
    0
  );

  // Base stats: the enemy type's, overridden by `overrides` (the boss keeps an
  // enemy type's model/behavior but starts from its own base stats). The
  // upgrade stack below is applied additively on top, exactly like a regular
  // enemy of that wave.
  const baseHealth = overrides?.health ?? enemyConfig.health;
  const baseSpeed = overrides?.speed ?? enemyConfig.speed;
  const baseReward = overrides?.reward ?? enemyConfig.reward;
  const baseSize = overrides?.size ?? enemyConfig.size;
  const baseHealthLoss = overrides?.healthLoss ?? enemyConfig.healthLoss;

  let health = baseHealth;
  let speed = baseSpeed;
  let regenPercent: number | undefined;
  let regenInterval: number | undefined;
  let regenFlat: number | undefined;
  let slowResistance: number | undefined;
  let dodgeChance: number | undefined;

  const reward = Math.round(
    baseReward * getTotalRewardMultiplierFromStack(applyUpgrades, enemyUpgrades)
  );

  const uniqueUpgradeIds = getUniqueUpgradeIdsInStackOrder(applyUpgrades);
  for (const upgradeId of uniqueUpgradeIds) {
    const upgrade = enemyUpgrades?.[upgradeId];
    if (!upgrade) continue;

    const stackTier = getStackTierForEnemy(upgradeId, applyUpgrades);
    const effect = getTieredUpgradeEffect(upgrade, stackTier);

    if (effect.healthMultiplier) {
      health = Math.round(health * effect.healthMultiplier);
    }
    if (effect.speedMultiplier) {
      speed *= effect.speedMultiplier;
    }
    if (effect.regenPercent !== undefined && effect.regenInterval !== undefined) {
      regenPercent = effect.regenPercent;
      regenInterval = effect.regenInterval;
    }
    if (effect.regenFlat !== undefined) {
      regenFlat = effect.regenFlat;
    }
    if (effect.slowResistance !== undefined) {
      slowResistance = Math.max(slowResistance ?? 0, effect.slowResistance);
    }
    if (effect.dodgeChance !== undefined) {
      dodgeChance = Math.max(dodgeChance ?? 0, effect.dodgeChance);
    }
  }

  const enemy: Enemy = {
    ...enemyConfig,
    id: getNextEnemyId(),
    type: enemyType,
    name: overrides?.name ?? enemyConfig.name,
    color: overrides?.color ?? enemyConfig.color,
    health,
    maxHealth: health,
    speed,
    reward,
    size: baseSize,
    healthLoss: baseHealthLoss,
    pathProgress: 0,
    pathIndex,
    x: startPosition.x,
    z: startPosition.z,
    upgrades: uniqueUpgradeIds,
    upgradeStacks: getUpgradeStacks(applyUpgrades),
    regenPercent,
    regenInterval,
    regenFlat,
    slowResistance,
    dodgeChance,
    // A boss can carry its own phase cycle (e.g. the Salt Colossus) even when
    // the base type does not define one; the type's config is the default.
    phase: overrides?.phase ?? enemyConfig.phase,
    // Same for the speed ramp: the boss (or any caller) can grant one the
    // base type does not define (the Sector 3 "Coil Runner" boss).
    speedRamp: overrides?.speedRamp ?? enemyConfig.speedRamp,
    // And the same for the body model: the level boss carries its own GLB
    // (the Sector 3 "Coil Runner"); absent = the type's default model.
    model: overrides?.model ?? enemyConfig.model,
    // And the same for the hit-flash tuning: the level boss can carry its own
    // (the full-body white overlay reads as a solid block on a large hull);
    // absent = the type's default (the shared defaults).
    hitFlash: overrides?.hitFlash ?? enemyConfig.hitFlash,
  };

  const entity = enemyActions(world).spawnEnemy(enemy);
  if (overrides?.isBoss) {
    entity.add(IsBoss);
  }
  if (overrides?.pathSwap) {
    entity.add(
      PathSwap({
        swaps: overrides.pathSwap.swaps,
        nextSwap: 0,
        telegraphReadyAt: 0,
        lastCrossAt: 0,
      })
    );
  }
  return enemy;
};
