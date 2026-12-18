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

/**
 * The level's statics, read live from the world's `IsLevel` entity.
 *
 * The level entity is the single source of truth for the level's load-time
 * data (grid, paths, waters, canyons, blockage) — sim and view alike — so the
 * view layer reads it through these hooks instead of the level store's cache.
 * Every value is a stable reference between level loads (the entity is
 * spawned once per load), so `useMemo`/`memo` consumers downstream stay put
 * across unrelated re-renders.
 */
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
