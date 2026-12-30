import {
  DEFAULT_WATER_BODY_DEPTH,
  DEFAULT_WATER_BODY_HEIGHT,
  DEFAULT_WATER_BODY_WIDTH,
  type Building,
  type PathWaypoint,
  type WaterBody,
  type WaterBodyConfig,
} from "../types/game";
import type { TileData } from "../types/utils";

const DEFAULT_PATH_HEIGHT = 0;

const clampToGrid = (value: number, gridSize: number) => {
  return Math.max(0, Math.min(gridSize - 1, Math.round(value)));
};

export const getLevelGridOffset = (gridSize: number, tileSize: number) => {
  return -(gridSize * tileSize) / 2;
};

export const tileToWorldCoordinate = (
  gridValue: number,
  gridSize: number,
  tileSize: number
) => {
  return getLevelGridOffset(gridSize, tileSize) + gridValue + tileSize / 2;
};

export const tileToWaypoint = (
  tile: TileData,
  gridSize: number,
  tileSize: number
): PathWaypoint => {
  return {
    x: tileToWorldCoordinate(tile.gridX, gridSize, tileSize),
    y: DEFAULT_PATH_HEIGHT,
    z: tileToWorldCoordinate(tile.gridZ, gridSize, tileSize),
  };
};

export const waypointToTileUnclamped = (
  waypoint: PathWaypoint,
  gridSize: number,
  tileSize: number
): TileData => {
  const gridOffset = getLevelGridOffset(gridSize, tileSize);
  return {
    gridX: Math.round((waypoint.x - gridOffset - tileSize / 2) / tileSize),
    gridZ: Math.round((waypoint.z - gridOffset - tileSize / 2) / tileSize),
  };
};

export const waypointToTile = (
  waypoint: PathWaypoint,
  gridSize: number,
  tileSize: number
): TileData => {
  const { gridX, gridZ } = waypointToTileUnclamped(
    waypoint,
    gridSize,
    tileSize
  );
  return {
    gridX: clampToGrid(gridX, gridSize),
    gridZ: clampToGrid(gridZ, gridSize),
  };
};

/** The grid cell under a flat-field point, or `null` outside the board. */
export const flatFieldToGridCell = (
  flatX: number,
  flatZ: number,
  gridSize: number,
  tileSize: number
): { gridX: number; gridZ: number } | null => {
  const gridOffset = getLevelGridOffset(gridSize, tileSize);
  // `+ 0` normalizes -0 so cell identity is unambiguous for object comparison.
  const gridX = Math.round((flatX - gridOffset - tileSize / 2) / tileSize) + 0;
  const gridZ = Math.round((flatZ - gridOffset - tileSize / 2) / tileSize) + 0;
  if (gridX < 0 || gridX >= gridSize || gridZ < 0 || gridZ >= gridSize) {
    return null;
  }
  return { gridX, gridZ };
};

// Convert building grid coordinates to world coordinates.
export const withRecalculatedBuildingCoordinates = (
  building: Building,
  gridSize: number,
  tileSize: number
): Building => {
  return {
    ...building,
    x: tileToWorldCoordinate(building.gridX, gridSize, tileSize),
    z: tileToWorldCoordinate(building.gridZ, gridSize, tileSize),
  };
};

export const withRecalculatedWaterCoordinates = (
  water: WaterBodyConfig,
  gridSize: number,
  tileSize: number
): WaterBody => {
  const width = water.width ?? DEFAULT_WATER_BODY_WIDTH;
  const depth = water.depth ?? DEFAULT_WATER_BODY_DEPTH;
  const height = DEFAULT_WATER_BODY_HEIGHT;
  return {
    id: water.id,
    gridX: water.gridX,
    gridZ: water.gridZ,
    shape: water.shape,
    color: water.color,
    variant: water.variant ?? "full",
    width,
    depth,
    height,
    x: tileToWorldCoordinate(water.gridX, gridSize, tileSize),
    z: tileToWorldCoordinate(water.gridZ, gridSize, tileSize),
  };
};
