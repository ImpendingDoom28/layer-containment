import type { World } from "koota";

import { getGameplayRandom } from "./gameplayRandom";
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

/** Base-stat overrides for a spawn; the upgrade stack is still applied on top. */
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
  /** Tags the spawned entity with `IsBoss`. */
  isBoss?: boolean;
  /** Grants the `PathSwap` ability; absent = no path-swap. */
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
  overrides?: SpawnLevelEnemyOverrides,
  random = getGameplayRandom(world)
): Enemy | null => {
  // The level's paths and enemy config come from the world.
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
      : Math.floor(random() * pathWaypoints.length);
  const startPosition = getPositionAlongMultiplePaths(
    pathWaypoints,
    pathIndex,
    0
  );

  // Base stats: the enemy type's, overridden by `overrides`.
  const baseHealth = overrides?.health ?? enemyConfig.health;
  const baseSpeed = overrides?.speed ?? enemyConfig.speed;
  const baseReward = overrides?.reward ?? enemyConfig.reward;
  const baseSize = overrides?.size ?? enemyConfig.size;
  const baseHealthLoss = overrides?.healthLoss ?? enemyConfig.healthLoss;

  let health = baseHealth;
  let speed = baseSpeed;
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
    regenFlat,
    slowResistance,
    dodgeChance,
    // A boss can carry its own phase cycle even when the base type does not.
    phase: overrides?.phase ?? enemyConfig.phase,
    // Same for the speed ramp.
    speedRamp: overrides?.speedRamp ?? enemyConfig.speedRamp,
    // Same for the body model.
    model: overrides?.model ?? enemyConfig.model,
    // Same for the hit-flash tuning.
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
