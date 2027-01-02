import { trait } from "koota";

import type {
  BossConfig,
  Building,
  CanyonConfig,
  EnemyType,
  PathWaypoint,
  Projectile,
  WaveConfig,
  WaterBody,
} from "../../types/game";
import type { TileBlockage } from "../../level/tilePlacement";

/** Tags the single level entity: the authoritative static load-time data the sim reads from the world instead of the store (keeps the sim portable). Spawned on load, destroyed on reset. */
export const IsLevel = trait();

/**
 * SoA grid geometry. `radius` = planet surface radius; `tileSize` = world units
 * per cell; `gridOffset` = board's flat-field center offset.
 */
export const LevelGrid = trait({
  gridSize: 0,
  radius: 0,
  gridOffset: 0,
  tileSize: 1,
});
export type LevelGridData = {
  gridSize: number;
  radius: number;
  gridOffset: number;
  tileSize: number;
};

/** AoS paths: one waypoint array per portal, in portal order. Systems must not retain the live reference across ticks. */
export const LevelPaths = trait((): PathWaypoint[][] => []);
export type LevelPathsData = PathWaypoint[][];

/** AoS wave plan: raw `waveConfigs` (before upgrade-stack application); `totalWaves` kept separate for "which wave am I on" reads. */
export type LevelWavesData = {
  totalWaves: number;
  waveConfigs: WaveConfig[];
};

const createDefaultLevelWaves = (): LevelWavesData => ({
  totalWaves: 0,
  waveConfigs: [],
});

export const LevelWaves = trait(createDefaultLevelWaves);

/** AoS boss definition, or `null` (null rather than absent so readers always find the trait). */
export const LevelBoss = trait((): BossConfig | null => null);
export type LevelBossData = BossConfig | null;

/** AoS buildings with recalculated world coordinates — the line-of-sight obstacles, read directly by combat. */
export const LevelBuildings = trait((): Building[] => []);
export type LevelBuildingsData = Building[];

/** AoS ambient-spawn enemy weights per type, or `null` (menu spawner falls back to a single type). */
export const LevelEnemyWeights = trait(
  (): Record<EnemyType, number> | null => null
);
export type LevelEnemyWeightsData = Record<EnemyType, number> | null;

/** AoS water bodies with recalculated world coordinates; the view's surfaces and occupancy masks read them from the world, not the store. */
export const LevelWaters = trait((): WaterBody[] => []);
export type LevelWatersData = WaterBody[];

/** AoS canyon tiles; the view's canyon renderers and occupancy masks read them from here. */
export const LevelCanyons = trait((): CanyonConfig[] => []);
export type LevelCanyonsData = CanyonConfig[];

/** AoS precomputed static tile blockage (paths, water, canyons, buildings), built once per load so placement reads O(1) masks from the world. */
export const LevelBlockage = trait((): TileBlockage | null => null);
export type LevelBlockageData = TileBlockage | null;

/** AoS showcase projectiles (the testing level's frozen static row), read by the `StaticProjectiles` renderer. */
export const LevelProjectiles = trait((): Projectile[] => []);
export type LevelProjectilesData = Projectile[];

/** SoA monotonic load id; a fresh id per (re)load prevents stale reveals from matching the current load. */
export const LevelRun = trait({ run: 0 });

/** Most recent portal spawn color by path index, cleared with the level. */
export const PortalLastEnemyColor = trait(
  (): Partial<Record<number, string>> => ({})
);

/**
 * AoS comet reveal: `null` when none in flight, else the load's `run`, `phase`
 * (`armed`/`revealed`) and `revealedAt` (view-clock impact time). The wave-1
 * gate and menu spawner hold first spawns until portals settle.
 */
export type CometReveal = {
  run: number;
  phase: "armed" | "revealed";
  startedAt?: number;
  revealedAt?: number;
};
export const CometReveal = trait((): CometReveal | null => null);
export type CometRevealData = CometReveal | null;
