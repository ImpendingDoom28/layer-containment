import type { LevelConfigData } from "../configs/levelConfig";
import type {
  LevelEditorSelection,
  LevelEditorTool,
  LevelEditorValidationIssue,
} from "../types/editor";
import type { WaterVariant } from "../types/game";
import type { TileData } from "../types/utils";
import {
  createEmptyLevelConfig,
  normalizeImportedLevel,
} from "../../utils/levelEditor";
import { validateLevel } from "../../utils/validateLevel";

export type Draft = {
  draftLevel: LevelConfigData;
  activeTool: LevelEditorTool;
  hoveredTile: TileData | null;
  selected: LevelEditorSelection;
  selectedPathIndex: number;
  validationIssues: LevelEditorValidationIssue[];
  hasUnsavedChanges: boolean;
  /** The water footprint painted by the water tool; `R` rotates it clockwise. */
  waterVariant: WaterVariant;
};

export type Patch = Partial<Draft>;

export const newDraft = (level?: LevelConfigData, tileSize = 1): Draft => ({
  draftLevel: level
    ? normalizeImportedLevel(level, tileSize)
    : createEmptyLevelConfig(),
  activeTool: "select",
  hoveredTile: null,
  selected: null,
  selectedPathIndex: 0,
  validationIssues: [],
  hasUnsavedChanges: false,
  waterVariant: "full",
});

export const editLevel = (
  state: Draft,
  changes: Partial<LevelConfigData>
): Patch => ({
  draftLevel: { ...state.draftLevel, ...changes },
  hasUnsavedChanges: true,
});

export const validateDraft = (state: Draft, tileSize: number) =>
  validateLevel(state.draftLevel, tileSize);
