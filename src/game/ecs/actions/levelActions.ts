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
import type { TileBlockage } from "../../level/tilePlacement";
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
  PortalLastEnemyColor,
  LevelRun,
  LevelWaves,
  LevelWaters,
} from "../traits/level";
import { LevelQuests } from "../traits/quest";

/**
 * Static level data stamped onto the `IsLevel` entity. Everything the
 * simulation needs is passed in explicitly so the actions stay store-free.
 */
export type LevelEntityData = {
  /** Load's monotonic id. */
  run: number;
  gridSize: number;
  radius: number;
  gridOffset: number;
  /** World units per grid cell (`tileSize`). */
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
  /** Testing level's showcase projectiles. */
  projectiles: Projectile[];
  /** Quest definitions; absent → empty `LevelQuests`. */
  quests?: QuestConfig[];
};

/** Owns the single `IsLevel` entity; a re-load replaces the previous one. */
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
      PortalLastEnemyColor(),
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
