import type { PathWaypoint, WaterVariant } from "../core/types/game";
import { isGridTileOnPath } from "./pathUtils";

/** Fixed order of water footprints; the index is the `waterVariant` mask code. */
export const WATER_VARIANTS: WaterVariant[] = [
  "full",
  "half-n",
  "half-e",
  "half-s",
  "half-w",
  "corner-nw",
  "corner-ne",
  "corner-se",
  "corner-sw",
];

export const waterVariantCode = (variant: WaterVariant): number =>
  WATER_VARIANTS.indexOf(variant);

/** Per-tile occupancy bitmask arrays; `waterVariant` stores each tile's footprint code. */
export type TileOccupancyMasks = {
  gridSize: number;
  water: Uint8Array;
  waterVariant: Uint8Array;
  canyon: Uint8Array;
  onPath: Uint8Array;
};

export type TileOccupancyParams = {
  gridSize: number;
  gridOffset: number;
  tileSize: number;
  pathWaypoints: PathWaypoint[][];
  pathWidth: number;
  waters: { gridX: number; gridZ: number; variant?: WaterVariant }[];
  canyons: { gridX: number; gridZ: number }[];
};

/** The path test is WeakMap-cached, so the masks are computed once per level load. */
export const computeTileOccupancyMasks = (
  params: TileOccupancyParams
): TileOccupancyMasks => {
  const {
    gridSize,
    gridOffset,
    tileSize,
    pathWaypoints,
    pathWidth,
    waters,
    canyons,
  } = params;
  const size = gridSize * gridSize;
  const water = new Uint8Array(size);
  const waterVariant = new Uint8Array(size);
  const canyon = new Uint8Array(size);
  const onPath = new Uint8Array(size);

  for (const w of waters) {
    const idx = w.gridZ * gridSize + w.gridX;
    if (idx >= 0 && idx < size) {
      water[idx] = 1;
      waterVariant[idx] = waterVariantCode(w.variant ?? "full");
    }
  }

  for (const c of canyons) {
    const idx = c.gridZ * gridSize + c.gridX;
    if (idx >= 0 && idx < size) canyon[idx] = 1;
  }

  for (let gridX = 0; gridX < gridSize; gridX += 1) {
    for (let gridZ = 0; gridZ < gridSize; gridZ += 1) {
      if (
        isGridTileOnPath(
          pathWaypoints,
          gridX,
          gridZ,
          gridOffset,
          tileSize,
          pathWidth
        )
      ) {
        onPath[gridZ * gridSize + gridX] = 1;
      }
    }
  }

  return { gridSize, water, waterVariant, canyon, onPath };
};
