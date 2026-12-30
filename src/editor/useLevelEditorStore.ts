import { create } from "zustand";

import { getCssColorValue } from "../ui/kit/lib/cssUtils";
import type { LevelConfigData } from "../game/configs/levelConfig";
import type { LevelEditorTool } from "./types";
import type { EnemyType, WaterVariant, WaveConfig } from "../game/types/game";
import type { TileData } from "../game/types/utils";
import {
  type Draft,
  newDraft,
  editLevel,
  validateDraft,
} from "./draft/draft";
import {
  addPath,
  removeSelectedPath,
  editWaypoint,
  removeWaypoint,
} from "./draft/paths";
import { removeBuilding, updateSelectedBuilding } from "./draft/buildings";
import { resizeGrid, rotateWater } from "./draft/terrain";
import {
  addWave,
  removeWave,
  addGroup,
  removeGroup,
  updateGroup,
  setEnemyWeight,
} from "./draft/waves";
import { tileAction } from "./draft/tileAction";

type LevelEditorStoreActions = {
  resetDraftLevel: () => void;
  loadDraftLevel: (level: LevelConfigData, tileSize: number) => void;
  setActiveTool: (tool: LevelEditorTool) => void;
  setHoveredTile: (tile: TileData | null) => void;
  setLevelName: (name: string) => void;
  setLabel: (value: string) => void;
  setDescription: (value: string) => void;
  setStartingHealth: (value: number) => void;
  setStartingMoney: (value: number) => void;
  setGridSize: (gridSize: number, tileSize: number) => void;
  setEnemyWeight: (enemyType: EnemyType, value: number | null) => void;
  addPath: () => void;
  selectPath: (pathIndex: number) => void;
  removeSelectedPath: () => void;
  selectBuilding: (buildingId: number) => void;
  updateSelectedBuilding: (
    updates: Partial<LevelConfigData["buildings"][number]>,
    tileSize: number
  ) => void;
  removeSelectedBuilding: () => void;
  selectWaypoint: (pathIndex: number, waypointIndex: number) => void;
  updateSelectedWaypoint: (tile: TileData, tileSize: number) => void;
  removeSelectedWaypoint: () => void;
  handleTileAction: (
    tile: TileData,
    tileSize: number,
    pathWidth: number
  ) => void;
  addWave: () => void;
  removeWave: (waveIndex: number) => void;
  addWaveEnemyGroup: (waveIndex: number) => void;
  updateWaveEnemyGroup: (
    waveIndex: number,
    enemyGroupIndex: number,
    updates: Partial<WaveConfig["enemies"][number]>
  ) => void;
  removeWaveEnemyGroup: (waveIndex: number, enemyGroupIndex: number) => void;
  validateDraftLevel: (tileSize: number) => boolean;
  clearValidationIssues: () => void;
  setWaterVariant: (variant: WaterVariant) => void;
  rotateWaterVariant: () => void;
};

type LevelEditorStore = Draft & LevelEditorStoreActions;

export const useLevelEditorStore = create<LevelEditorStore>((set, get) => ({
  ...newDraft(),
  resetDraftLevel: () => set(newDraft()),
  loadDraftLevel: (level, size) => set(newDraft(level, size)),
  setActiveTool: (activeTool) => set({ activeTool }),
  setHoveredTile: (hoveredTile) => set({ hoveredTile }),
  setLevelName: (name) => set((state) => editLevel(state, { name })),
  setLabel: (label) => set((state) => editLevel(state, { label })),
  setDescription: (description) =>
    set((state) => editLevel(state, { description })),
  setStartingHealth: (startingHealth) =>
    set((state) => editLevel(state, { startingHealth })),
  setStartingMoney: (startingMoney) =>
    set((state) => editLevel(state, { startingMoney })),
  setGridSize: (grid, size) => set((state) => resizeGrid(state, grid, size)),
  setEnemyWeight: (type, value) =>
    set((state) => setEnemyWeight(state, type, value)),
  addPath: () => set(addPath),
  selectPath: (pathIndex) =>
    set({
      selectedPathIndex: pathIndex,
      selected: { type: "path", pathIndex },
    }),
  removeSelectedPath: () => set(removeSelectedPath),
  selectBuilding: (id) => set({ selected: { type: "building", id } }),
  updateSelectedBuilding: (updates, size) =>
    set((state) => updateSelectedBuilding(state, updates, size)),
  removeSelectedBuilding: () =>
    set((state) =>
      state.selected?.type === "building"
        ? removeBuilding(state, state.selected.id)
        : state
    ),
  selectWaypoint: (pathIndex, waypointIndex) =>
    set({
      selectedPathIndex: pathIndex,
      selected: { type: "waypoint", pathIndex, waypointIndex },
    }),
  updateSelectedWaypoint: (tile, size) =>
    set((state) => editWaypoint(state, tile, size, "move")),
  removeSelectedWaypoint: () =>
    set((state) =>
      state.selected?.type === "waypoint"
        ? removeWaypoint(
            state,
            state.selected.pathIndex,
            state.selected.waypointIndex
          )
        : state
    ),
  handleTileAction: (tile, size, width) =>
    set((state) => {
      const color =
        state.activeTool === "water"
          ? getCssColorValue("scene-water")
          : state.activeTool === "placeBuilding"
            ? getCssColorValue("editor-default-building")
            : "";
      return tileAction(state, tile, size, width, color);
    }),
  addWave: () => set(addWave),
  removeWave: (i) => set((state) => removeWave(state, i)),
  addWaveEnemyGroup: (i) => set((state) => addGroup(state, i)),
  updateWaveEnemyGroup: (i, j, updates) =>
    set((state) => updateGroup(state, i, j, updates)),
  removeWaveEnemyGroup: (i, j) => set((state) => removeGroup(state, i, j)),
  validateDraftLevel: (size) => {
    const validationIssues = validateDraft(get(), size);
    set({ validationIssues });
    return validationIssues.length === 0;
  },
  clearValidationIssues: () => set({ validationIssues: [] }),
  setWaterVariant: (waterVariant) => set({ waterVariant }),
  rotateWaterVariant: () => set(rotateWater),
}));

/** A tile comparing its own cell re-renders only when the cursor crosses it. */
export const createEditorTileHoveredSelector =
  (gridX: number, gridZ: number) => (state: LevelEditorStore) =>
    state.hoveredTile?.gridX === gridX && state.hoveredTile?.gridZ === gridZ;
