import type { LevelConfigData } from "../../game/configs/levelConfig";
import type { WaterVariant } from "../../game/types/game";
import type { TileData } from "../../game/types/utils";
import { clampGridSize } from "../../game/level/gridSizeLimits";
import {
  getLevelGridOffset,
  withRecalculatedBuildingCoordinates,
} from "../../game/level/grid";
import {
  clampWaterToGrid,
  createCanyonDefaults,
  filterCanyonsToGrid,
  filterWatersToGrid,
  resizePathWaypoints,
} from "../levelFiles";
import {
  createTileBlockage,
  getTilePlacementState,
  type TileBlockage,
} from "../../game/level/tilePlacement";
import { withCache } from "../../shared/withCache";
import { editLevel, type Draft, type Patch } from "./draft";

const getNextWaterId = (level: LevelConfigData) => {
  const maxId = level.waters.reduce(
    (currentMax, water) => Math.max(currentMax, water.id),
    0
  );

  return maxId + 1;
};

const createWaterDefaults = (
  gridX: number,
  gridZ: number,
  level: LevelConfigData,
  variant: WaterVariant,
  color: string
) => ({
  id: getNextWaterId(level),
  gridX,
  gridZ,
  shape: "box" as const,
  color,
  variant,
});

/** Clockwise cycle over the eight partial water footprints. */
const WATER_VARIANT_ROTATION: Partial<Record<WaterVariant, WaterVariant>> = {
  "half-n": "half-e",
  "half-e": "half-s",
  "half-s": "half-w",
  "half-w": "half-n",
  "corner-nw": "corner-ne",
  "corner-ne": "corner-se",
  "corner-se": "corner-sw",
  "corner-sw": "corner-nw",
};

// Cached per draft object and per tileSize/pathWidth: each edit produces a fresh
// `draftLevel`, and a drag runs many per-tile checks against the same draft.
const getDraftBlockage = withCache(
  (level: LevelConfigData, tileSize: number, pathWidth: number): TileBlockage =>
    createTileBlockage({
      gridSize: level.gridSize,
      gridOffset: getLevelGridOffset(level.gridSize, tileSize),
      tileSize,
      pathWaypoints: level.pathWaypoints,
      pathWidth,
      buildings: level.buildings,
      waters: level.waters,
      canyons: level.canyons,
    })
);

export const getDraftTilePlacementState = (
  level: LevelConfigData,
  gridX: number,
  gridZ: number,
  tileSize: number,
  pathWidth: number
) =>
  getTilePlacementState({
    gridX,
    gridZ,
    blockage: getDraftBlockage(level, tileSize, pathWidth),
    towers: [],
  });

export const resizeGrid = (
  state: Draft,
  gridSize: number,
  tileSize: number
): Patch => {
  const nextGridSize = clampGridSize(gridSize);

  return {
    draftLevel: {
      ...state.draftLevel,
      gridSize: nextGridSize,
      pathWaypoints: resizePathWaypoints(
        state.draftLevel.pathWaypoints,
        state.draftLevel.gridSize,
        nextGridSize,
        tileSize
      ),
      waters: filterWatersToGrid(
        state.draftLevel.waters.map((w) => clampWaterToGrid(w, nextGridSize)),
        nextGridSize
      ),
      canyons: filterCanyonsToGrid(state.draftLevel.canyons, nextGridSize),
      buildings: state.draftLevel.buildings.map((building) =>
        withRecalculatedBuildingCoordinates(
          {
            ...building,
            gridX: Math.max(0, Math.min(nextGridSize - 1, building.gridX)),
            gridZ: Math.max(0, Math.min(nextGridSize - 1, building.gridZ)),
          },
          nextGridSize,
          tileSize
        )
      ),
    },
    hasUnsavedChanges: true,
  };
};
export const rotateWater = (state: Draft): Patch => {
  const next = WATER_VARIANT_ROTATION[state.waterVariant];
  return next ? { waterVariant: next } : state;
};

export const toggleWater = (
  state: Draft,
  tile: TileData,
  hasWater: boolean,
  color: string
): Patch => {
  const level = state.draftLevel;
  const waters = hasWater
    ? level.waters.filter(
        (w) => w.gridX !== tile.gridX || w.gridZ !== tile.gridZ
      )
    : [
        ...level.waters,
        createWaterDefaults(
          tile.gridX,
          tile.gridZ,
          level,
          state.waterVariant,
          color
        ),
      ];
  return editLevel(state, {
    waters: filterWatersToGrid(waters, level.gridSize),
  });
};

export const toggleCanyon = (state: Draft, tile: TileData): Patch => {
  const level = state.draftLevel;
  const keep = (item: TileData) =>
    item.gridX !== tile.gridX || item.gridZ !== tile.gridZ;
  const canyons = level.canyons.every(keep)
    ? [...level.canyons, createCanyonDefaults(tile.gridX, tile.gridZ, level)]
    : level.canyons.filter(keep);
  return editLevel(state, {
    canyons: filterCanyonsToGrid(canyons, level.gridSize),
  });
};
