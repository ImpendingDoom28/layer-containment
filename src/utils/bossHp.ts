import type {
  BossConfig,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../core/types/game";
import {
  getStackTierForEnemy,
  getTieredUpgradeEffect,
  getUniqueUpgradeIdsInStackOrder,
} from "./enemyUpgradeTierEffects";

/** Whether a wave is one of the level's boss waves. */
export const isBossWave = (
  boss: BossConfig | null | undefined,
  waveNumber: number
): boolean => !!boss && waveNumber > 0 && waveNumber % boss.everyNthWave === 0;

/**
 * The boss's base HP for a boss wave: each later appearance is multiplied
 * by `hpGrowthPerAppearance` per prior appearance.
 */
export const bossHealthForWave = (
  boss: BossConfig | null | undefined,
  waveNumber: number
): number => {
  if (!boss || !isBossWave(boss, waveNumber)) return 0;
  const appearance = waveNumber / boss.everyNthWave;
  const hpScale = (boss.hpGrowthPerAppearance ?? 1) ** (appearance - 1);
  return Math.round(boss.baseStats.health * hpScale);
};

/**
 * `bossHealthForWave` with the wave's upgrade stack applied, so the preview
 * shows the same number the boss spawns with.
 */
export const bossHealthWithUpgrades = (
  boss: BossConfig | null | undefined,
  waveNumber: number,
  upgradeStack: readonly EnemyUpgradeId[] = [],
  enemyUpgrades?: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null
): number => {
  const baseHealth = bossHealthForWave(boss, waveNumber);
  if (baseHealth === 0) return 0;
  let health = baseHealth;
  if (enemyUpgrades) {
    for (const upgradeId of getUniqueUpgradeIdsInStackOrder(upgradeStack)) {
      const upgrade = enemyUpgrades[upgradeId];
      if (!upgrade) continue;
      const stackTier = getStackTierForEnemy(upgradeId, upgradeStack);
      const effect = getTieredUpgradeEffect(upgrade, stackTier);
      if (effect.healthMultiplier) {
        health = Math.round(health * effect.healthMultiplier);
      }
    }
  }
  return health;
};
