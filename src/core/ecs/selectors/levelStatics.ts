import type { World } from "koota";

import type {
  CanyonConfig,
  WaterBody,
} from "../../types/game";
import type { TileBlockage } from "../../../utils/tilePlacement";
import {
  IsLevel,
  LevelBlockage,
  LevelCanyons,
  LevelGrid,
  LevelPaths,
  LevelWaters,
  type LevelGridData,
  type LevelPathsData,
} from "../traits/level";

// The level's statics, read live from the world's `IsLevel` entity. Every
// value is a stable reference between level loads.
export const getLevelStatics = (
  world: World
): {
  grid: LevelGridData;
  pathWaypoints: LevelPathsData;
  waters: WaterBody[];
  canyons: CanyonConfig[];
  blockage: TileBlockage | null;
} | null => {
  const entity = world.queryFirst(IsLevel);
  if (!entity) return null;
  const grid = entity.get(LevelGrid);
  const pathWaypoints = entity.get(LevelPaths);
  const waters = entity.get(LevelWaters);
  const canyons = entity.get(LevelCanyons);
  const blockage = entity.get(LevelBlockage);
  if (
    !grid ||
    !pathWaypoints ||
    waters === undefined ||
    canyons === undefined ||
    blockage === undefined
  ) {
    return null;
  }
  return { grid, pathWaypoints, waters, canyons, blockage };
};
