import { z } from "zod";

import {
  ENEMY_TYPES,
  ENEMY_UPGRADE_IDS,
  PROJECTILE_TYPES,
  TOWER_TYPES,
} from "../contentCatalog";

import {
  LEVEL_CONFIG_CACHE_BUST,
  LEVEL_CONFIG_FILE_IDS,
} from "../../constants/playableLevels";
import { loadFile } from "../../utils/fileLoader";
import { computeWaveTotalEnemies } from "../../utils/waveEnemyCounts";
import { MAX_GRID_SIZE, MIN_GRID_SIZE } from "../../utils/gridSizeLimits";
import type {
  BossConfig,
  Building,
  CanyonConfig,
  CorrupterAuraConfig,
  Enemy,
  EnemyUpgradeStack,
  HitFlashConfig,
  PathWaypoint,
  PhaseConfig,
  Projectile,
  SpeedRampConfig,
  WaterBody,
  WaterBodyConfig,
} from "../types/game";
import type { QuestConfig } from "../types/quests";

const towerTypeSchema = z.enum(TOWER_TYPES);
const enemyTypeSchema = z.enum(ENEMY_TYPES);

export const healPulseConfigSchema = z.object({
  radius: z.number(),
  intervalSeconds: z.number(),
  healAmount: z.number(),
});
export const splitConfigSchema = z.object({
  minChildren: z.number().int().min(1),
  maxChildren: z.number().int().min(1),
});
export const phaseConfigSchema: z.ZodType<PhaseConfig> = z.object({
  solidSeconds: z.number().positive(),
  phaseSeconds: z.number().positive(),
  phaseSpeedMultiplier: z.number().positive(),
});
export const corrupterAuraConfigSchema: z.ZodType<CorrupterAuraConfig> =
  z.object({
    radius: z.number().positive(),
  });
// Both fields are optional: absent = the shared defaults.
export const hitFlashConfigSchema: z.ZodType<HitFlashConfig> = z.object({
  markerScale: z.number().positive().optional(),
  peakOpacity: z.number().min(0).max(1).optional(),
});
export const speedRampConfigSchema: z.ZodType<SpeedRampConfig> = z.object({
  tilesPerStep: z.number().int().min(1),
  baseMultiplier: z.number().gt(1),
  multiplierGrowth: z.number().gt(1),
  maxMultiplier: z.number().gt(1),
});
const projectileTypeSchema = z.enum(PROJECTILE_TYPES);
// Buildings additionally support `"rubble"`.
const waterShapeSchema = z.enum(["box", "cylinder"]);
const buildingShapeSchema = z.enum(["box", "cylinder", "rubble"]);

// Older editor exports may still refer to the former full-detail directory.
const modelUrlSchema = z
  .string()
  .transform((url) =>
    url.replace(/^((?:\.\/|\/)?assets\/models\/)lod-high\//, "$1")
  );

// Shared `{ url, node }` GLB override.
export const modelSchema = z.object({
  url: modelUrlSchema,
  node: z.string(),
});

// Absent = the default kit model.
const buildingModelSchema = modelSchema;

// Render-only: the game-kit GLB ("kit", default) or the plain primitive.
const buildingStyleSchema = z.enum(["kit", "primitive"]);

const pathWaypointSchema: z.ZodType<PathWaypoint> = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});

/** Footprint of a water pool within its tile. */
export const waterVariantSchema = z.enum([
  "full",
  "half-n",
  "half-e",
  "half-s",
  "half-w",
  "corner-nw",
  "corner-ne",
  "corner-se",
  "corner-sw",
]);

const waterBodyConfigFields = z.object({
  id: z.number(),
  gridX: z.number(),
  gridZ: z.number(),
  shape: waterShapeSchema,
  color: z.string(),
  variant: waterVariantSchema.default("full"),
  width: z.number().optional(),
  depth: z.number().optional(),
});

export const waterBodyConfigSchema: z.ZodType<WaterBodyConfig> =
  waterBodyConfigFields;

/** A non-buildable rocky basin. Coordinates must be integer grid indices. */
export const canyonConfigSchema: z.ZodType<CanyonConfig> = z.object({
  id: z.number(),
  gridX: z.number().int(),
  gridZ: z.number().int(),
});

/** Resolved water instance. */
export const waterBodySchema: z.ZodType<WaterBody> = z.object({
  id: z.number(),
  gridX: z.number(),
  gridZ: z.number(),
  shape: waterShapeSchema,
  color: z.string(),
  variant: waterVariantSchema,
  width: z.number(),
  depth: z.number(),
  height: z.number(),
  x: z.number(),
  z: z.number(),
});

const waveEnemyGroupSchema = z.object({
  type: enemyTypeSchema,
  count: z.number(),
  spawnInterval: z.number(),
  /** Portal (path index) the group emerges from. */
  pathIndex: z.number().int().min(0).optional(),
});

// The boss/showcase enemy model override: `{ url, node }` plus the optional
// pre-baked LOD variants (`EnemyModelSpec.lod`). Exported so `gameConfig`
// parses `enemyTypes.<type>.model` with the same shape (the plain `modelSchema`
// would strip the `lod` key on parse).
export const enemyModelSchema = z.object({
  url: modelUrlSchema,
  node: z.string(),
  lod: z
    .object({
      mid: z.string(),
      low: z.string(),
    })
    .optional(),
});

// `everyNthWave` has `.default(4)`: optional on the input side, required on the output.
const bossConfigSchema: z.ZodType<
  BossConfig,
  z.ZodTypeDef,
  Omit<BossConfig, "everyNthWave"> & { everyNthWave?: number }
> = z.object({
  name: z.string().min(1),
  everyNthWave: z.number().int().min(2).default(4),
  baseStats: z.object({
    health: z.number().positive(),
    speed: z.number().positive(),
    size: z.number().positive(),
    healthLoss: z.number().int().min(1),
    reward: z.number().positive(),
  }),
  hpGrowthPerAppearance: z.number().positive().optional(),
  model: enemyModelSchema.optional(),
  pathSwap: z
    .array(
      z.object({
        // Strictly below the movement system's path-end threshold (0.99).
        atProgress: z.number().min(0).lt(0.99),
        targetPathIndex: z.number().int().min(0),
        minAppearance: z.number().int().min(1).optional(),
      })
    )
    .optional(),
  speedRamp: speedRampConfigSchema.optional(),
  hitFlash: hitFlashConfigSchema.optional(),
});

const waveConfigSchema = z
  .object({
    /** Optional spawn cap. Legacy levels may specify it on every wave. */
    totalEnemies: z.number().optional(),
    enemies: z.array(waveEnemyGroupSchema),
  })
  .transform(({ totalEnemies, enemies }) => ({
    enemies,
    totalEnemies: totalEnemies ?? computeWaveTotalEnemies({ enemies }),
  }));

// A quest is built from exactly one live counter; the schema rejects zero or several.
const questCountersSchema = z
  .object({
    /** Cap on enemies allowed to reach the base. */
    leaks: z.number().int().min(0).optional(),
    /** Completes when the run is won. */
    victory: z.literal(true).optional(),
    wavesStarted: z.number().int().min(1).optional(),
    towersPlaced: z.number().int().min(1).optional(),
    towersSold: z.number().int().min(1).optional(),
    kills: z.number().int().min(1).optional(),
    killsByType: z
      .record(enemyTypeSchema, z.number().int().min(1))
      .refine((types) => Object.keys(types).length === 1, {
        message: "killsByType must target exactly one enemy type",
      })
      .optional(),
    totalGoldEarned: z.number().int().min(1).optional(),
  })
  .refine(
    (counters) =>
      [
        counters.leaks,
        counters.victory,
        counters.wavesStarted,
        counters.towersPlaced,
        counters.towersSold,
        counters.kills,
        counters.killsByType,
        counters.totalGoldEarned,
      ].filter((value) => value !== undefined).length === 1,
    { message: "a quest must define exactly one counter" }
  );

export const questConfigSchema: z.ZodType<QuestConfig> = z.object({
  id: z.string().min(1),
  additional: z.boolean().optional(),
  labelKey: z.string().min(1),
  labelParams: z.record(z.union([z.string(), z.number()])).optional(),
  counters: questCountersSchema,
  /** Stays open until a win with the condition. */
  deferred: z.boolean().optional(),
});

const buildingSchema: z.ZodType<Building> = z.object({
  id: z.number(),
  gridX: z.number(),
  gridZ: z.number(),
  x: z.number(),
  z: z.number(),
  shape: buildingShapeSchema,
  width: z.number(),
  depth: z.number(),
  height: z.number(),
  color: z.string(),
  style: buildingStyleSchema.optional(),
  model: buildingModelSchema.optional(),
});

const towerSchema = z.object({
  id: z.number(),
  type: towerTypeSchema,
  gridX: z.number(),
  gridZ: z.number(),
  x: z.number(),
  z: z.number(),
});

const enemyUpgradeIdSchema = z.enum(ENEMY_UPGRADE_IDS);

const enemyUpgradeStackSchema: z.ZodType<EnemyUpgradeStack> = z.object({
  id: enemyUpgradeIdSchema,
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});

const enemySchema: z.ZodType<Enemy> = z.object({
  id: z.number(),
  type: enemyTypeSchema,
  name: z.string(),
  health: z.number(),
  speed: z.number(),
  reward: z.number(),
  color: z.string(),
  size: z.number(),
  healthLoss: z.number(),
  maxHealth: z.number(),
  pathProgress: z.number(),
  pathIndex: z.number(),
  x: z.number(),
  z: z.number(),
  upgrades: z.array(enemyUpgradeIdSchema),
  upgradeStacks: z.array(enemyUpgradeStackSchema).optional(),
  regenFlat: z.number().optional(),
  slowResistance: z.number().optional(),
  dodgeChance: z.number().optional(),
  healPulse: healPulseConfigSchema.optional(),
  nextHealPulseAt: z.number().optional(),
  split: splitConfigSchema.optional(),
  phase: phaseConfigSchema.optional(),
  corrupterAura: corrupterAuraConfigSchema.optional(),
  speedRamp: speedRampConfigSchema.optional(),
  model: enemyModelSchema.optional(),
});

const projectileSchema: z.ZodType<Projectile> = z.object({
  id: z.number(),
  towerId: z.number(),
  towerType: towerTypeSchema,
  projectileType: projectileTypeSchema,
  startX: z.number(),
  startY: z.number(),
  startZ: z.number(),
  targetX: z.number(),
  targetY: z.number(),
  targetZ: z.number(),
  targetId: z.number(),
  damage: z.number(),
  speed: z.number(),
  range: z.number(),
  color: z.string(),
  slowAmount: z.number().optional(),
  slowDuration: z.number().optional(),
  aoeRadius: z.number().optional(),
  maxPierce: z.number().optional(),
  pierceEnemyIds: z.array(z.number()).optional(),
});

/** Every level config file the game ships, derived from the level registry. */
export type LevelConfigFiles = (typeof LEVEL_CONFIG_FILE_IDS)[number];

export const DEFAULT_STARTING_HEALTH = 20;

export const levelConfigSchema = z.object({
  name: z.string().min(1),
  /** Human-facing name shown in the level picker. */
  label: z.string().default(""),
  /** One-line blurb shown under the label in the level picker. */
  description: z.string().default(""),
  startingMoney: z.number(),
  /** Base (player HQ) max health for this level. */
  startingHealth: z.number().finite().min(1).default(DEFAULT_STARTING_HEALTH),
  gridSize: z.number().finite().int().min(MIN_GRID_SIZE).max(MAX_GRID_SIZE),
  tileColor: z.string().optional(),
  groundColor: z.string().optional(),
  waters: z.array(waterBodyConfigSchema).default([]),
  /** Non-buildable canyon tiles; a path crossing them is bridged. */
  canyons: z.array(canyonConfigSchema).default([]),
  pathWaypoints: z.array(z.array(pathWaypointSchema)),
  waveConfigs: z.array(waveConfigSchema).default([]),
  /** Declarative quest definitions. */
  quests: z
    .array(questConfigSchema)
    .default([])
    .refine(
      (quests) =>
        new Set(quests.map((quest) => quest.id)).size === quests.length,
      { message: "quest ids must be unique within a level" }
    ),
  /** Per-level boss definition. */
  boss: bossConfigSchema.optional(),
  buildings: z.array(buildingSchema).default([]),
  towers: z.array(towerSchema).default([]),
  enemies: z.array(enemySchema).default([]),
  projectiles: z.array(projectileSchema).default([]),
  enemyWeights: z.record(enemyTypeSchema, z.number()).nullable().default(null),
});

export type LevelConfigData = z.infer<typeof levelConfigSchema>;

export const parseLevelConfigData = (data: unknown) => {
  return levelConfigSchema.safeParse(data);
};

export const loadLevelConfigFile = async (levelName: LevelConfigFiles) => {
  // The ?v= query is the SW precache key (see public/sw.js) and doubles as a
  // content cache-buster: bump LEVEL_CONFIG_CACHE_BUST when a level config's
  // contents change, so returning clients get the fresh file instead of the
  // old cached copy.
  let data = await loadFile(
    `/configs/levels/${levelName}`,
    `?v=${LEVEL_CONFIG_CACHE_BUST}`
  );
  if (!data) {
    // Worker-upgrade window: the installed (old) worker only precached the
    // unversioned URL, so an offline ?v= load misses its cache. Retry the
    // unversioned URL вЂ” online it fetches the fresh file (the query is a
    // cache-buster, not a different file), offline it serves the old copy
    // the old worker still has.
    data = await loadFile(`/configs/levels/${levelName}`);
  }
  if (!data) {
    throw new Error(`Failed to load level configuration file: ${levelName}`);
  }

  const result = parseLevelConfigData(data);
  if (!result.success) {
    throw new Error(
      `Level configuration validation failed for ${levelName}: ${result.error.message}`
    );
  }

  return result.data;
};
