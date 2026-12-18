import { useQueryFirst, useTrait } from "koota/react";

import {
  IsLevel,
  LevelBlockage,
  LevelCanyons,
  LevelBuildings,
  LevelGrid,
  LevelPaths,
  LevelWaters,
} from "../ecs/traits/level";
import type { TileBlockage } from "../../utils/tilePlacement";

/**
 * The level's statics, read live from the world's `IsLevel` entity: the grid
 * geometry, the paths, the waters, the canyons and the precomputed tile
 * blockage. The level entity is the single source of truth for the level's
 * load-time data (the simulation and the view alike), so the view layer reads
 * it through this hook instead of the level store's cache.
 *
 * Re-renders only when the level (re)loads: every trait is an AoS callback
 * trait holding a stable reference between loads (the entity is spawned once
 * per load and destroyed on reset), so `useTrait` subscribers see the fresh
 * values exactly once per load and the `memo`-ized consumers downstream stay
 * put across unrelated re-renders.
 */
export const useLevelStatics = () => {
  const levelEntity = useQueryFirst(IsLevel);
  const grid = useTrait(levelEntity, LevelGrid);
  const pathWaypoints = useTrait(levelEntity, LevelPaths);
  const waters = useTrait(levelEntity, LevelWaters);
  const canyons = useTrait(levelEntity, LevelCanyons);
  const blockage = useTrait(levelEntity, LevelBlockage);
  const buildings = useTrait(levelEntity, LevelBuildings);

  return {
    gridSize: grid?.gridSize ?? 0,
    gridOffset: grid?.gridOffset ?? 0,
    radius: grid?.radius ?? 0,
    levelTileSize: grid?.tileSize ?? 0,
    pathWaypoints: pathWaypoints ?? [],
    waters: waters ?? [],
    canyons: canyons ?? [],
    blockage: (blockage ?? null) as TileBlockage | null,
    buildings: buildings ?? [],
  };
};
