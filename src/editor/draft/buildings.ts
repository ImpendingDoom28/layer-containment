import type { LevelConfigData } from "../../game/configs/levelConfig";
import type { TileData } from "../../game/types/utils";
import { withRecalculatedBuildingCoordinates } from "../../game/level/grid";
import { editLevel, type Draft, type Patch } from "./draft";

const getNextBuildingId = (level: LevelConfigData) => {
  const maxId = level.buildings.reduce(
    (currentMax, building) => Math.max(currentMax, building.id),
    0
  );

  return maxId + 1;
};

const createBuildingDefaults = (
  gridX: number,
  gridZ: number,
  level: LevelConfigData,
  tileSize: number,
  color: string
) => {
  return withRecalculatedBuildingCoordinates(
    {
      id: getNextBuildingId(level),
      gridX,
      gridZ,
      x: gridX,
      z: gridZ,
      shape: "box",
      width: 0.8,
      depth: 0.8,
      height: 1.8,
      color,
      style: "kit",
    },
    level.gridSize,
    tileSize
  );
};

export const placeBuilding = (
  state: Draft,
  tile: TileData,
  tileSize: number,
  color: string
): Patch => {
  const building = createBuildingDefaults(
    tile.gridX,
    tile.gridZ,
    state.draftLevel,
    tileSize,
    color
  );
  return {
    ...editLevel(state, {
      buildings: [...state.draftLevel.buildings, building],
    }),
    selected: { type: "building", id: building.id },
  };
};

export const updateSelectedBuilding = (
  state: Draft,
  updates: Partial<LevelConfigData["buildings"][number]>,
  tileSize: number
): Patch => {
  if (state.selected?.type !== "building") {
    return state;
  }

  const selectedBuildingId = state.selected.id;

  const nextBuildings = state.draftLevel.buildings.map((building) => {
    if (building.id !== selectedBuildingId) {
      return building;
    }

    return withRecalculatedBuildingCoordinates(
      {
        ...building,
        ...updates,
        gridX:
          updates.gridX === undefined
            ? building.gridX
            : Math.max(
                0,
                Math.min(state.draftLevel.gridSize - 1, updates.gridX)
              ),
        gridZ:
          updates.gridZ === undefined
            ? building.gridZ
            : Math.max(
                0,
                Math.min(state.draftLevel.gridSize - 1, updates.gridZ)
              ),
      },
      state.draftLevel.gridSize,
      tileSize
    );
  });

  return {
    draftLevel: {
      ...state.draftLevel,
      buildings: nextBuildings,
    },
    hasUnsavedChanges: true,
  };
};
export const removeBuilding = (state: Draft, id: number): Patch => ({
  ...editLevel(state, {
    buildings: state.draftLevel.buildings.filter(
      (building) => building.id !== id
    ),
  }),
  selected: null,
});
