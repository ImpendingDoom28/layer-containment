import type { LevelConfigData } from "./levelConfig";
import type { DifficultyConfig } from "./difficultyConfig";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  EnemyUpgradeTier,
} from "../types/game";

export type DifficultyTransformResult = {
  /** Level config with the tier's multipliers applied. */
  levelData: LevelConfigData;
  /** Enemy catalog with the tier's multipliers applied. */
  enemyTypes: Record<EnemyType, EnemyConfig>;
  /** Empower catalog with the gold bonus disabled when the tier turns it off. */
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig>;
  /** Whether a tower keeps its full refund (Hard turns this off). */
  fullRefund: boolean;
};

/**
 * Applies a difficulty tier's multipliers. Pure: the level JSONs stay
 * difficulty-agnostic. `startingHealth` never drops below 1; the boss's
 * health is scaled before `hpGrowthPerAppearance` (intended).
 */
export const applyDifficulty = (
  levelData: LevelConfigData,
  enemyTypes: Record<EnemyType, EnemyConfig>,
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig>,
  difficulty: DifficultyConfig
): DifficultyTransformResult => {
  const startingMoney = Math.round(
    levelData.startingMoney * difficulty.goldMultiplier
  );
  const startingHealth = Math.max(
    1,
    Math.round(levelData.startingHealth * difficulty.healthMultiplier)
  );

  const scaledEnemyTypes = {} as Record<EnemyType, EnemyConfig>;
  for (const [type, config] of Object.entries(enemyTypes)) {
    scaledEnemyTypes[type as EnemyType] = {
      ...config,
      health: Math.round(config.health * difficulty.enemyHealthMultiplier),
      speed: config.speed * difficulty.enemySpeedMultiplier,
      reward: Math.round(config.reward * difficulty.rewardMultiplier),
    };
  }

  const scaledEnemyUpgrades = {} as Record<
    EnemyUpgradeId,
    EnemyUpgradeConfig
  >;
  for (const [id, upgrade] of Object.entries(enemyUpgrades)) {
    if (difficulty.empowerGoldBonus) {
      scaledEnemyUpgrades[id as EnemyUpgradeId] = upgrade;
      continue;
    }
    scaledEnemyUpgrades[id as EnemyUpgradeId] = {
      ...upgrade,
      tiers: upgrade.tiers.map(
        (tier) => ({ ...tier, rewardMultiplier: 1 }) as EnemyUpgradeTier
      ) as [EnemyUpgradeTier, EnemyUpgradeTier, EnemyUpgradeTier],
    };
  }

  const scaledBoss = levelData.boss
    ? {
        ...levelData.boss,
        baseStats: {
          ...levelData.boss.baseStats,
          health: Math.round(
            levelData.boss.baseStats.health * difficulty.bossHealthMultiplier
          ),
        },
      }
    : levelData.boss;

  const scaledQuests = levelData.quests.map((quest) => {
    const leaks = quest.counters.leaks;
    if (leaks === undefined) return quest;
    const adjusted = Math.max(1, leaks + difficulty.leakCapAdjustment);
    if (adjusted === leaks) return quest;
    const labelParams = quest.labelParams
      ? { ...quest.labelParams, count: adjusted }
      : quest.labelParams;
    return {
      ...quest,
      labelParams,
      counters: { ...quest.counters, leaks: adjusted },
    };
  });

  return {
    levelData: {
      ...levelData,
      startingMoney,
      startingHealth,
      boss: scaledBoss,
      quests: scaledQuests,
    },
    enemyTypes: scaledEnemyTypes,
    enemyUpgrades: scaledEnemyUpgrades,
    fullRefund: difficulty.fullRefundAlways,
  };
};
