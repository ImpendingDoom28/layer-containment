import type { World } from "koota";

import type {
  BossConfig,
  Building,
  EnemyType,
  PathWaypoint,
  WaveConfig,
} from "../../types/game";
import {
  IsLevel,
  LevelBoss,
  LevelBuildings,
  LevelEnemyWeights,
  LevelGrid,
  LevelPaths,
  LevelWaves,
} from "../traits/level";

/**
 * The level entity's static data, assembled from its traits. The simulation's
 * systems read the level this way (paths, grid, wave plan, boss, LOS
 * buildings) instead of the level store, which keeps the pipeline portable —
 * a `testWorld` + one `spawnLevelEntity` call needs no zustand.
 */
export type LevelData = {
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
  if (
    !grid ||
    !paths ||
    !waves ||
    boss === undefined ||
    buildings === undefined ||
    enemyWeights === undefined
  ) {
    return null;
  }
  return {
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
  };
};
