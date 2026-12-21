import { describe, expect, it } from "vitest";

import type { LevelConfigData } from "./levelConfig";
import { applyDifficulty } from "./difficultyTransform";
import type { DifficultyConfig } from "./difficultyConfig";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../types/game";

const makeLevel = (): LevelConfigData => ({
  name: "Test",
  label: "Test",
  description: "",
  startingMoney: 150,
  startingHealth: 20,
  gridSize: 8,
  waters: [],
  canyons: [],
  pathWaypoints: [[{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }]],
  waveConfigs: [],
  buildings: [],
  towers: [],
  enemies: [],
  projectiles: [],
  quests: [],
  enemyWeights: null,
});

const makeEnemyTypes = (): Record<EnemyType, EnemyConfig> =>
  ({
    basic: {
      id: "basic",
      name: "Troop",
      health: 50,
      speed: 1.4,
      reward: 10,
      color: "#fff",
      size: 0.4,
      healthLoss: 1,
    },
    fast: {
      id: "fast",
      name: "Wraith",
      health: 30,
      speed: 2.5,
      reward: 5,
      color: "#fff",
      size: 0.3,
      healthLoss: 1,
    },
  }) as Record<EnemyType, EnemyConfig>;

const makeEnemyUpgrades = (): Record<EnemyUpgradeId, EnemyUpgradeConfig> =>
  ({
    armored: {
      id: "armored",
      name: "Armored",
      description: "+50% health",
      displayRank: 1,
      indicatorColor: "#6b7280",
      tiers: [
        { healthMultiplier: 1.5, rewardMultiplier: 1.05 },
        { healthMultiplier: 1.75, rewardMultiplier: 1.105 },
        { healthMultiplier: 2, rewardMultiplier: 1.1875 },
      ],
    },
  }) as Record<EnemyUpgradeId, EnemyUpgradeConfig>;

const makeDifficulty = (
  overrides: Partial<DifficultyConfig> = {}
): DifficultyConfig => ({
  goldMultiplier: 1,
  healthMultiplier: 1,
  enemyHealthMultiplier: 1,
  enemySpeedMultiplier: 1,
  rewardMultiplier: 1,
  bossHealthMultiplier: 1,
  empowerGoldBonus: true,
  leakCapAdjustment: 0,
  fullRefundAlways: true,
  ...overrides,
});

describe("applyDifficulty", () => {
  it("scales starting money and health by the tier multipliers", () => {
    const result = applyDifficulty(
      makeLevel(),
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ goldMultiplier: 0.67, healthMultiplier: 0.6 })
    );

    expect(result.levelData.startingMoney).toBe(101); // 150 * 0.67 = 100.5 → 101
    expect(result.levelData.startingHealth).toBe(12); // 20 * 0.6 = 12
  });

  it("never drops the HQ health below 1", () => {
    const result = applyDifficulty(
      { ...makeLevel(), startingHealth: 1 },
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ healthMultiplier: 0.1 })
    );

    expect(result.levelData.startingHealth).toBe(1);
  });

  it("scales enemy health, speed and reward", () => {
    const result = applyDifficulty(
      makeLevel(),
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({
        enemyHealthMultiplier: 1.3,
        enemySpeedMultiplier: 1.1,
        rewardMultiplier: 0.8,
      })
    );

    expect(result.enemyTypes.basic.health).toBe(65); // 50 * 1.3
    expect(result.enemyTypes.basic.speed).toBeCloseTo(1.54); // 1.4 * 1.1
    expect(result.enemyTypes.basic.reward).toBe(8); // 10 * 0.8
    expect(result.enemyTypes.fast.health).toBe(39); // 30 * 1.3 = 39
    expect(result.enemyTypes.fast.reward).toBe(4); // 5 * 0.8 = 4
  });

  it("scales the boss base health before the growth per appearance", () => {
    const level: LevelConfigData = {
      ...makeLevel(),
      boss: {
        name: "Colossus",
        everyNthWave: 4,
        baseStats: {
          health: 1000,
          speed: 0.6,
          size: 1.2,
          healthLoss: 3,
          reward: 50,
        },
        hpGrowthPerAppearance: 1.5,
      },
    };
    const result = applyDifficulty(
      level,
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ bossHealthMultiplier: 1.5 })
    );

    expect(result.levelData.boss?.baseStats.health).toBe(1500);
    expect(result.levelData.boss?.hpGrowthPerAppearance).toBe(1.5);
  });

  it("adjusts leak-cap quests and their label params", () => {
    const level: LevelConfigData = {
      ...makeLevel(),
      quests: [
        {
          id: "leak-cap",
          labelKey: "quests.noLeaks",
          labelParams: { count: 3 },
          counters: { leaks: 3 },
          deferred: true,
        },
      ],
    };
    const result = applyDifficulty(
      level,
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ leakCapAdjustment: -1 })
    );

    expect(result.levelData.quests[0].counters.leaks).toBe(2);
    expect(result.levelData.quests[0].labelParams?.["count"]).toBe(2);
  });

  it("never lets a leak cap drop below 1", () => {
    const level: LevelConfigData = {
      ...makeLevel(),
      quests: [
        {
          id: "leak-cap",
          labelKey: "quests.noLeaks",
          labelParams: { count: 1 },
          counters: { leaks: 1 },
          deferred: true,
        },
      ],
    };
    const result = applyDifficulty(
      level,
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ leakCapAdjustment: -5 })
    );

    expect(result.levelData.quests[0].counters.leaks).toBe(1);
  });

  it("leaves non-leak quests untouched", () => {
    const level: LevelConfigData = {
      ...makeLevel(),
      quests: [
        {
          id: "start-wave",
          labelKey: "quests.startWave",
          labelParams: { count: 7 },
          counters: { wavesStarted: 7 },
        },
      ],
    };
    const result = applyDifficulty(
      level,
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ leakCapAdjustment: 2 })
    );

    expect(result.levelData.quests[0].counters.wavesStarted).toBe(7);
  });

  it("disables the empower gold bonus when the tier turns it off", () => {
    const result = applyDifficulty(
      makeLevel(),
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ empowerGoldBonus: false })
    );

    for (const tier of result.enemyUpgrades.armored.tiers) {
      expect(tier.rewardMultiplier).toBe(1);
    }
    // The other effects are preserved.
    expect(result.enemyUpgrades.armored.tiers[0].healthMultiplier).toBe(1.5);
  });

  it("keeps the empower gold bonus when the tier allows it", () => {
    const result = applyDifficulty(
      makeLevel(),
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ empowerGoldBonus: true })
    );

    expect(result.enemyUpgrades.armored.tiers[0].rewardMultiplier).toBe(1.05);
  });

  it("reports the full-refund flag from the tier", () => {
    const hard = applyDifficulty(
      makeLevel(),
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ fullRefundAlways: false })
    );
    expect(hard.fullRefund).toBe(false);

    const easy = applyDifficulty(
      makeLevel(),
      makeEnemyTypes(),
      makeEnemyUpgrades(),
      makeDifficulty({ fullRefundAlways: true })
    );
    expect(easy.fullRefund).toBe(true);
  });
});