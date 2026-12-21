import { z } from "zod";

import { loadFile } from "../../utils/fileLoader";

/** The difficulty tiers the game ships; the settings store's default is `normal`. */
export const DIFFICULTY_IDS = ["easy", "normal", "hard"] as const;

export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export const DEFAULT_DIFFICULTY: DifficultyId = "normal";

/**
 * One difficulty tier's multipliers, applied at level-load time to the level
 * config and the game config's runtime slice (see `applyDifficulty`). Every
 * field is a pure multiplier or a boolean rule — the level JSONs stay
 * difficulty-agnostic and the transform is the single source of truth.
 */
export const difficultyConfigSchema = z.object({
  /** Scales `levelData.startingMoney`. */
  goldMultiplier: z.number().positive(),
  /** Scales `levelData.startingHealth` (the HQ health budget). */
  healthMultiplier: z.number().positive(),
  /** Scales every enemy type's `health`. */
  enemyHealthMultiplier: z.number().positive(),
  /** Scales every enemy type's `speed`. */
  enemySpeedMultiplier: z.number().positive(),
  /** Scales every enemy type's kill `reward`. */
  rewardMultiplier: z.number().positive(),
  /** Scales `levelData.boss.baseStats.health` (before `hpGrowthPerAppearance`). */
  bossHealthMultiplier: z.number().positive(),
  /**
   * False disables the Empower upgrades' gold bonus: every tier's
   * `rewardMultiplier` is forced to 1 (Easy keeps the Empower system visible
   * but non-punishing).
   */
  empowerGoldBonus: z.boolean(),
  /** Added to leak-cap quests' `counters.leaks` (Easy +2 loose, Hard −1 strict, min 1). */
  leakCapAdjustment: z.number().int(),
  /** True = towers placed between waves keep the full refund on Hard too. */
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

// Mirrors the game config's loader: one shared in-flight promise (so concurrent
// callers dedupe to a single fetch), cleared on failure so a transient error
// can be retried.
let pendingConfig: Promise<DifficultyConfigs> | null = null;

/**
 * Loads the difficulty multipliers. Call this before starting a run to ensure
 * the config is loaded (the session's `startRun` awaits it).
 */
export const loadDifficultyConfig = (): Promise<DifficultyConfigs> => {
  if (pendingConfig === null) {
    pendingConfig = fetchDifficultyConfig().catch((error) => {
      pendingConfig = null;
      throw error;
    });
  }

  return pendingConfig;
};