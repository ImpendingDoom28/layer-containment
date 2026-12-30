import { z } from "zod";

import {
  ENEMY_TYPES,
  ENEMY_UPGRADE_IDS,
  PROJECTILE_TYPES,
  TOWER_TYPES,
  TOWER_TARGETING_MODES,
} from "./contentCatalog";

import type {
  TowerConfig,
  EnemyConfig,
  EnemyUpgradeConfig,
} from "../types/game";
import { loadFile } from "../../shared/fileLoader";
import {
  speedRampConfigSchema,
  enemyModelSchema,
  hitFlashConfigSchema,
  healPulseConfigSchema,
  splitConfigSchema,
  phaseConfigSchema,
  corrupterAuraConfigSchema,
} from "./levelConfig";

const towerTargetingSchema = z.enum(TOWER_TARGETING_MODES);
const projectileTypeSchema = z.enum(PROJECTILE_TYPES);
const towerTypeSchema = z.enum(TOWER_TYPES);
const enemyTypeSchema = z.enum(ENEMY_TYPES);

const enemyUpgradeIdSchema = z.enum(ENEMY_UPGRADE_IDS);

const muzzlePointSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});
const towerMuzzleSchema = z.object({
  turretNode: z.string().optional(),
  barrelNode: z.string().optional(),
  muzzle: muzzlePointSchema.nullable(),
  muzzleOffsets: z.array(muzzlePointSchema).optional(),
});

const towerConfigSchema: z.ZodType<TowerConfig> = z.object({
  id: towerTypeSchema,
  name: z.string(),
  cost: z.number(),
  damage: z.number(),
  range: z.number(),
  minRange: z.number().optional(),
  fireRate: z.number(),
  targeting: towerTargetingSchema,
  slowAmount: z.number().optional(),
  slowDuration: z.number().optional(),
  aoeRadius: z.number().optional(),
  maxPierce: z.number().optional(),
  projectileType: projectileTypeSchema,
  projectileSpeed: z.number(),
  color: z.string(),
  description: z.string(),
  model: enemyModelSchema,
  muzzle: towerMuzzleSchema,
  idleNode: z.string().optional(),
  topShape: z.enum(["cone", "sphere", "cylinder", "flat", "coil"]).optional(),
  bodyWidthScale: z.number().optional(),
  topScale: z.number().optional(),
  relayNeighborDamageBonusFraction: z.number().optional(),
  relayNeighborRangeBonusFraction: z.number().optional(),
  relayDiminishingFactor: z.number().optional(),
  maxChainHops: z.number().optional(),
  chainDamageMultiplierPerHop: z.number().optional(),
});

const enemyConfigSchema: z.ZodType<EnemyConfig> = z.object({
  id: enemyTypeSchema,
  name: z.string(),
  health: z.number(),
  speed: z.number(),
  reward: z.number(),
  color: z.string(),
  size: z.number(),
  healthLoss: z.number(),
  description: z.string().optional(),
  healPulse: healPulseConfigSchema.optional(),
  split: splitConfigSchema.optional(),
  phase: phaseConfigSchema.optional(),
  corrupterAura: corrupterAuraConfigSchema.optional(),
  // Kept so a parsed `enemyTypes` entry preserves the ability (Zod's default
  // parse would otherwise strip the undeclared key).
  speedRamp: speedRampConfigSchema.optional(),
  // Kept so a parsed `enemyTypes` entry preserves an optional body-model
  // override — including its pre-baked LOD variants (Zod's default parse
  // would otherwise strip the `lod` key).
  model: enemyModelSchema.optional(),
  // Kept so a parsed `enemyTypes` entry preserves the optional hit-flash
  // tuning (Zod's default parse would otherwise strip it).
  hitFlash: hitFlashConfigSchema.optional(),
});

const enemyUpgradeTierSchema = z.object({
  rewardMultiplier: z.number().optional(),
  healthMultiplier: z.number().optional(),
  speedMultiplier: z.number().optional(),
  countGrowth: z.number().optional(),
  spawnIntervalReduction: z.number().optional(),
  slowResistance: z.number().optional(),
  regenFlat: z.number().optional(),
  dodgeChance: z.number().optional(),
});

const enemyUpgradeConfigSchema: z.ZodType<EnemyUpgradeConfig> = z.object({
  id: enemyUpgradeIdSchema,
  name: z.string(),
  description: z.string(),
  displayRank: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  tiers: z.tuple([
    enemyUpgradeTierSchema,
    enemyUpgradeTierSchema,
    enemyUpgradeTierSchema,
  ]),
  indicatorColor: z.string(),
});

export const gameConfigSchema = z
  .object({
    tileSize: z.number(),
    towerSellPriceMultiplier: z.number(),
    towerTypes: z.record(towerTypeSchema, towerConfigSchema),
    enemyTypes: z.record(enemyTypeSchema, enemyConfigSchema),
    enemyUpgrades: z.record(enemyUpgradeIdSchema, enemyUpgradeConfigSchema),
    pathWidth: z.number(),
    pathYOffset: z.number(),
    towerHeight: z.number(),
    towerBaseRadius: z.number(),
    projectileSize: z.number(),
  })
  .superRefine((config, ctx) => {
    for (const [field, ids] of [
      ["towerTypes", TOWER_TYPES],
      ["enemyTypes", ENEMY_TYPES],
      ["enemyUpgrades", ENEMY_UPGRADE_IDS],
    ] as const) {
      const entries = config[field] as Record<
        string,
        { id: string } | undefined
      >;
      for (const id of ids) {
        if (!entries[id])
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field, id],
            message: "Required entry is missing",
          });
        else if (entries[id].id !== id)
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field, id, "id"],
            message: `ID must match key ${id}`,
          });
      }
    }
  });

export type GameConfigData = z.infer<typeof gameConfigSchema>;

// A shared in-flight promise makes concurrent calls share one fetch; kept
// after success so later callers get the cached config, cleared on failure so
// a transient error can be retried.
let pendingConfig: Promise<GameConfigData> | null = null;

const fetchGameConfig = async (): Promise<GameConfigData> => {
  const data = await loadFile(`/configs/game`);
  if (!data) {
    throw new Error("Failed to load game configuration file");
  }

  const result = gameConfigSchema.safeParse(data);
  if (!result.success) {
    throw new Error(
      `Game configuration validation failed: ${result.error.message}`
    );
  }

  return result.data;
};

/** Loads game configuration from JSON file. */
export function loadGameConfig() {
  if (pendingConfig === null) {
    pendingConfig = fetchGameConfig().catch((error) => {
      pendingConfig = null;
      throw error;
    });
  }

  return pendingConfig;
}
