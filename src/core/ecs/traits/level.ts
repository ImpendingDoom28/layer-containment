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
import type { TileBlockage } from "../../../utils/tilePlacement";

/**
 * Tags the single level entity: the level's static, load-time data that the
 * simulation needs. Spawned once on level load (by the level store's
 * `initializeLevelState`) and destroyed on load reset — the same lifetime as
 * the per-run `IsStats`/`IsRun` entities. It is the authoritative source for
 * the level's paths, grid, wave plan and boss, so the pipeline's systems read
 * it from the world instead of the level store: the simulation becomes
 * portable (a `testWorld` + one `spawnLevelEntity` call, no zustand) and the
 * level store shrinks to a view-layer cache.
 */
export const IsLevel = trait();

/**
 * SoA: the level's grid geometry. `radius` is the planet surface radius
 * (`getPlanetRadius(gridSize, tileSize)`) — stored here so the movement and
 * combat systems do not need the game store's `tileSize` to map flat field
 * coordinates onto the sphere. `tileSize` (world units per grid cell) is
 * stored too so tile-based mechanics (the speed-ramp step distance) read it
 * from the level entity instead of the game store. `gridOffset` is the
 * board's flat-field center offset (the view's placement overlay reads the
 * store's copy; kept here so the whole level is one entity).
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

/**
 * AoS: the level's paths — one waypoint array per portal, in portal order.
 * AoS (callback) because it is a nested array of objects (SoA traits hold
 * primitives only). Systems read the live reference and must not retain it
 * across ticks. `LevelPaths()` (no data) is the empty-level default.
 */
export const LevelPaths = trait((): PathWaypoint[][] => []);
export type LevelPathsData = PathWaypoint[][];

/**
 * AoS: the level's wave plan — how many waves there are and their per-wave
 * enemy composition (the raw `waveConfigs`, before upgrade-stack application).
 * `totalWaves` is `waveConfigs.length`, kept separate for the common
 * "which wave am I on / of" reads.
 */
export type LevelWavesData = {
  totalWaves: number;
  waveConfigs: WaveConfig[];
};

const createDefaultLevelWaves = (): LevelWavesData => ({
  totalWaves: 0,
  waveConfigs: [],
});

export const LevelWaves = trait(createDefaultLevelWaves);

/**
 * AoS: the level's boss definition, or `null` when the level has no boss
 * waves (the default). Absent-equivalent is encoded as `null` so readers
 * always find the trait on the level entity and only null-check the value.
 */
export const LevelBoss = trait((): BossConfig | null => null);
export type LevelBossData = BossConfig | null;

/**
 * AoS: the level's buildings with recalculated world coordinates — the
 * line-of-sight obstacles for tower targeting (each becomes a footprint the
 * ray is clipped against). Stored recalculated (not raw config) so the
 * combat system reads them directly without re-deriving from grid cells.
 */
export const LevelBuildings = trait((): Building[] => []);
export type LevelBuildingsData = Building[];

/**
 * AoS: the level's ambient-spawn enemy weights (per enemy type), or `null`
 * when the level defines none (the main-menu backdrop then falls back to a
 * single enemy type). `null` (not absent) so the menu spawner always finds
 * the trait on the level entity.
 */
export const LevelEnemyWeights = trait(
  (): Record<EnemyType, number> | null => null
);
export type LevelEnemyWeightsData = Record<EnemyType, number> | null;

/**
 * AoS: the level's water bodies with recalculated world coordinates (the
 * same recalculation the level store performs at load: `gridX`/`gridZ` cells
 * baked into world-space positions). The view's `Ground`, `WaterBasin`,
 * `WaterSurface` and the occupancy masks read them from here instead of the
 * level store — the world is the single source of truth for the level's
 * statics, sim and view alike.
 */
export const LevelWaters = trait((): WaterBody[] => []);
export type LevelWatersData = WaterBody[];

/**
 * AoS: the level's canyon tiles (`gridX`/`gridZ` cells). The view's
 * `CanyonBasin`, `CanyonTile` and the occupancy masks read them from here.
 */
export const LevelCanyons = trait((): CanyonConfig[] => []);
export type LevelCanyonsData = CanyonConfig[];

/**
 * AoS: the precomputed static tile blockage (paths, water, canyons,
 * buildings) for the loaded level. Built once per load by
 * `initializeLevelState` and stamped here, so the tower placement action and
 * the placement overlay read O(1) masks from the world instead of the level
 * store's copy (and the action becomes testable on a plain `testWorld`).
 */
export const LevelBlockage = trait((): TileBlockage | null => null);
export type LevelBlockageData = TileBlockage | null;

/**
 * AoS: the level's showcase projectiles (the testing level's static row —
 * the frozen visuals the live instanced pool does not draw, since no tower
 * fires them). The `StaticProjectiles` renderer reads them from here instead
 * of the level store — the world is the single source of truth for the
 * level's statics, sim and view alike.
 */
export const LevelProjectiles = trait((): Projectile[] => []);
export type LevelProjectilesData = Projectile[];

/**
 * SoA: the load's monotonic id (the level store's `levelEnterRun` counter),
 * stamped here so the world-side reveal gate can match a reveal's `run`
 * against the current load without reading the store. Every (re)load gets a
 * fresh id, so a stale reveal left by a previous scene can never match.
 */
export const LevelRun = trait({ run: 0 });

/**
 * AoS: the level's comet reveal — `null` when no reveal is in flight, else
 * the load's `run`, its `phase` (`armed` = the comet is still in flight,
 * `revealed` = it has struck and the portals are rising) and the view-clock
 * time the impact landed (`revealedAt`). The `CometStrike` orchestrator arms
 * it and flips it to `revealed`; the wave-1 gate (`revealSettle`) and the
 * main-menu ambient spawner read it to hold the first spawns until the
 * portals have settled. Torn down with the level entity, so a stale reveal
 * from a previous load can never leak into the next one.
 */
export type CometReveal = {
  run: number;
  phase: "armed" | "revealed";
  revealedAt?: number;
};
export const CometReveal = trait((): CometReveal | null => null);
export type CometRevealData = CometReveal | null;
