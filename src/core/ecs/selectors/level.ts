import type { World } from "koota";

import type {
  BossConfig,
  Building,
  EnemyType,
  PathWaypoint,
  Projectile,
  WaveConfig,
  CanyonConfig,
  WaterBody,
} from "../../types/game";
import type { TileBlockage } from "../../../utils/tilePlacement";
import {
  IsLevel,
  LevelBoss,
  LevelBuildings,
  LevelBlockage,
  LevelCanyons,
  LevelEnemyWeights,
  LevelGrid,
  LevelProjectiles,
  LevelPaths,
  LevelRun,
  LevelWaves,
  LevelWaters,
} from "../traits/level";

/**
 * The level entity's static data, assembled from its traits. The simulation's
 * systems read the level this way (paths, grid, wave plan, boss, LOS
 * buildings) instead of the level store, which keeps the pipeline portable —
 * a `testWorld` + one `spawnLevelEntity` call needs no zustand.
 */
export type LevelData = {
  /** The load's monotonic id (the level store's `levelEnterRun` counter). */
  run: number;
  gridSize: number;
  radius: number;
  gridOffset: number;
  tileSize: number;
  pathWaypoints: PathWaypoint[][];
  totalWaves: number;
  waveConfigs: WaveConfig[];
  boss: BossConfig | null;
  buildings: Building[];
  enemyWeights: Record<EnemyType, number> | null;
  waters: WaterBody[];
  canyons: CanyonConfig[];
  blockage: TileBlockage | null;
  projectiles: Projectile[];
};

/**
 * Reads the single `IsLevel` entity's data, or `null` when no level is
 * spawned (the world before a level load, e.g. a fresh `testWorld`).
 */
export const getLevel = (world: World): LevelData | null => {
  const entity = world.queryFirst(IsLevel);
  if (!entity) return null;
  const grid = entity.get(LevelGrid);
  const paths = entity.get(LevelPaths);
  const waves = entity.get(LevelWaves);
  const boss = entity.get(LevelBoss);
  const buildings = entity.get(LevelBuildings);
  const enemyWeights = entity.get(LevelEnemyWeights);
  const waters = entity.get(LevelWaters);
  const canyons = entity.get(LevelCanyons);
  const blockage = entity.get(LevelBlockage);
  const projectiles = entity.get(LevelProjectiles);
  const run = entity.get(LevelRun)?.run ?? 0;
  if (
    !grid ||
    !paths ||
    !waves ||
    boss === undefined ||
    buildings === undefined ||
    enemyWeights === undefined ||
    waters === undefined ||
    canyons === undefined ||
    blockage === undefined ||
    projectiles === undefined
  ) {
    return null;
  }
  return {
    run,
    gridSize: grid.gridSize,
    radius: grid.radius,
    gridOffset: grid.gridOffset,
    tileSize: grid.tileSize,
    pathWaypoints: paths,
    totalWaves: waves.totalWaves,
    waveConfigs: waves.waveConfigs,
    boss,
    buildings,
    enemyWeights,
    waters,
    canyons,
    blockage,
    projectiles,
  };
};
