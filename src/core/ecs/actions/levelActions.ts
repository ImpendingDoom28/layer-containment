import { createActions } from "koota";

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
import type { QuestConfig } from "../../types/quests";
import type { TileBlockage } from "../../../utils/tilePlacement";
import {
  CometReveal,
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
import { LevelQuests } from "../traits/quest";

/**
 * Static level data, captured at load time and stamped onto the single
 * `IsLevel` entity. Everything the simulation needs from the level (its
 * paths, grid radius, wave plan, boss, LOS buildings) is passed in explicitly
 * so the actions module stays free of store reads — the level store (or a
 * test) assembles it once and hands it over.
 */
export type LevelEntityData = {
  /** The load's monotonic id (the level store's `levelEnterRun` counter). */
  run: number;
  gridSize: number;
  radius: number;
  gridOffset: number;
  /** World units per grid cell (the game config's `tileSize`). */
  tileSize: number;
  pathWaypoints: PathWaypoint[][];
  totalWaves: number;
  waveConfigs: WaveConfig[];
  boss: BossConfig | null;
  buildings: Building[];
  enemyWeights: Record<EnemyType, number> | null;
  /** The level's water bodies (world coordinates, recalculated at load). */
  waters: WaterBody[];
  /** The level's canyon tiles (grid cells). */
  canyons: CanyonConfig[];
  /** The precomputed static tile blockage (paths/water/canyons/buildings). */
  blockage: TileBlockage | null;
  /** The level's showcase projectiles (the testing level's static row). */
  projectiles: Projectile[];
  /** The level's quest definitions (static level data). Optional: a level
   * without quests stamps an empty `LevelQuests` (the HUD then shows none). */
  quests?: QuestConfig[];
};

/**
 * Owns the single `IsLevel` entity: (re)spawned on level load, destroyed on
 * reset. A re-load (a restart on the same level, or a different level)
 * replaces the previous entity first so the world never holds two levels —
 * the same pattern as `runActions.startRun` / `spawnBase`.
 */
export const levelActions = createActions((world) => ({
  spawnLevelEntity: (data: LevelEntityData): void => {
    for (const entity of world.query(IsLevel)) {
      entity.destroy();
    }
    world.spawn(
      IsLevel,
      LevelRun({ run: data.run }),
      CometReveal(),
      LevelGrid({
        gridSize: data.gridSize,
        radius: data.radius,
        gridOffset: data.gridOffset,
        tileSize: data.tileSize,
      }),
      LevelPaths(data.pathWaypoints),
      LevelWaves({
        totalWaves: data.totalWaves,
        waveConfigs: data.waveConfigs,
      }),
      LevelBoss(data.boss),
      LevelBuildings(data.buildings),
      LevelEnemyWeights(data.enemyWeights),
      LevelWaters(data.waters),
      LevelCanyons(data.canyons),
      LevelBlockage(data.blockage),
      LevelProjectiles(data.projectiles),
      LevelQuests(data.quests ?? [])
    );
  },

  removeLevelEntity: (): void => {
    for (const entity of world.query(IsLevel)) {
      entity.destroy();
    }
  },
}));
