import { useMemo } from "react";

import type { PathWaypoint } from "../../game/types/game";
import {
  computeTileOccupancyMasks,
  type TileOccupancyMasks,
} from "../../game/level/tileOccupancy";

export type TileOccupancyInputs = {
  gridSize: number;
  gridOffset: number;
  tileSize: number;
  pathWaypoints: PathWaypoint[][];
  pathWidth: number;
  waters: { gridX: number; gridZ: number }[];
  canyons: { gridX: number; gridZ: number }[];
};

/**
 * Per-tile path/water/canyon occupancy masks; inputs are level data (never
 * mutate during play), so the memo rebuilds only on (re)load.
 */
export const useTileOccupancyMasks = (
  inputs: TileOccupancyInputs
): TileOccupancyMasks => {
  const {
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  } = inputs;
  return useMemo(
    () =>
      computeTileOccupancyMasks({
        gridSize,
        gridOffset,
        tileSize,
        pathWaypoints,
        pathWidth,
        waters,
        canyons,
      }),
    [
      gridSize,
      gridOffset,
      tileSize,
      pathWaypoints,
      pathWidth,
      waters,
      canyons,
    ]
  );
};
