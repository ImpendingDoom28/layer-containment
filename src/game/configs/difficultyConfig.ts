import { z } from "zod";

import { loadFile } from "../../shared/fileLoader";

/** The difficulty tiers the game ships. */
export const DIFFICULTY_IDS = ["easy", "normal", "hard"] as const;

export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export const DEFAULT_DIFFICULTY: DifficultyId = "normal";

/** One difficulty tier's multipliers, applied at level-load time (see `applyDifficulty`); the level JSONs stay difficulty-agnostic. */
export const difficultyConfigSchema = z.object({
  /** Scales `levelData.startingMoney`. */
  goldMultiplier: z.number().positive(),
  /** Scales `levelData.startingHealth`. */
  healthMultiplier: z.number().positive(),
  enemyHealthMultiplier: z.number().positive(),
  enemySpeedMultiplier: z.number().positive(),
  rewardMultiplier: z.number().positive(),
  /** Scales boss base health (before `hpGrowthPerAppearance`). */
  bossHealthMultiplier: z.number().positive(),
  /** False forces every tier's `rewardMultiplier` to 1 (Easy keeps Empower visible but non-punishing). */
  empowerGoldBonus: z.boolean(),
  /** Added to leak-cap quests' `counters.leaks` (min 1). */
  leakCapAdjustment: z.number().int(),
  /** True = between-wave towers keep the full refund on Hard too. */
  fullRefundAlways: z.boolean(),
});

export type DifficultyConfig = z.infer<typeof difficultyConfigSchema>;

export type DifficultyConfigs = Record<DifficultyId, DifficultyConfig>;

const difficultyConfigsSchema = z.record(
  z.enum(DIFFICULTY_IDS),
  difficultyConfigSchema
) as z.ZodType<DifficultyConfigs>;

const fetchDifficultyConfig = async (): Promise<DifficultyConfigs> => {
  const data = await loadFile(`/configs/difficulty`);
  if (!data) {
    throw new Error("Failed to load difficulty configuration file");
  }

  const result = difficultyConfigsSchema.safeParse(data);
  if (!result.success) {
    throw new Error(
      `Difficulty configuration validation failed: ${result.error.message}`
    );
  }

  return result.data;
};

// One shared in-flight promise (dedupes concurrent callers), cleared on failure.
let pendingConfig: Promise<DifficultyConfigs> | null = null;

/** Loads the difficulty multipliers (the session's `startRun` awaits it). */
export const loadDifficultyConfig = (): Promise<DifficultyConfigs> => {
  if (pendingConfig === null) {
    pendingConfig = fetchDifficultyConfig().catch((error) => {
      pendingConfig = null;
      throw error;
    });
  }

  return pendingConfig;
};
