import { useQueryFirst, useTrait } from "koota/react";

import {
  IsLevel,
  LevelBlockage,
  LevelCanyons,
  LevelBuildings,
  LevelGrid,
  LevelPaths,
  LevelWaters,
} from "../../game/ecs/traits/level";
import type { TileBlockage } from "../../game/level/tilePlacement";

/**
 * The level's statics, read live from the world's `IsLevel` entity. Re-renders
 * only when the level (re)loads: traits hold stable references between loads.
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
