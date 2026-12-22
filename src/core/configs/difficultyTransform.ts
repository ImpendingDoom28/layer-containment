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
  /** The level config with the tier's multipliers applied. */
  levelData: LevelConfigData;
  /** The enemy catalog with the tier's health/speed/reward multipliers applied. */
  enemyTypes: Record<EnemyType, EnemyConfig>;
  /**
   * The Empower upgrade catalog with the gold bonus disabled when the tier
   * turns it off (`rewardMultiplier` forced to 1); otherwise unchanged.
   */
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig>;
  /**
   * Whether a tower placed between waves keeps its full refund. Hard turns
   * this off (the 75% sell fraction applies at all times).
   */
  fullRefund: boolean;
};

/**
 * Applies a difficulty tier's multipliers to the level config and the game
 * config's runtime slice. Pure: the level JSONs stay difficulty-agnostic and
 * the caller (the game session's `startRun`) feeds the result into the level
 * load and the world config publish.
 *
 * - `startingMoney` / `startingHealth` are rounded to whole numbers (the HQ
 *   health budget must stay an integer; `startingHealth` never drops below 1).
 * - Enemy health and reward are rounded; speed keeps its fractional multiplier
 *   (a fractional speed is fine for the movement system).
 * - The boss's `baseStats.health` is scaled before `hpGrowthPerAppearance`,
 *   so later appearances on Hard scale harder (intended).
 * - Leak-cap quests get `leakCapAdjustment` added to `counters.leaks` (min 1)
 *   and the matching `labelParams.count` updated so the HUD label agrees.
 * - When `empowerGoldBonus` is false, every Empower tier's `rewardMultiplier`
 *   is forced to 1 (the gold bonus is disabled, the system stays visible).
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