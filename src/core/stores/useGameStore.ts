import { create } from "zustand";

import type {
  TowerType,
  GameStatus,
  TowerConfig,
  EnemyType,
  EnemyConfig,
  EnemyUpgradeId,
  EnemyUpgradeConfig,
} from "../types/game";
import { GameConfigData } from "../configs/gameConfig";
import { getIsDocumentVisible } from "../../utils/isDocumentVisible";

type GameStoreState = {
  /**
   * The type of tower that is currently selected to place from the tower shop
   */
  selectedTowerTypeToPlace: TowerType | null;

  tileSize: number;
  pathWidth: number;
  pathYOffset: number;
  towerBaseRadius: number;
  towerHeight: number;
  towerSellPriceMultiplier: number;
  enemyTypes: Record<EnemyType, EnemyConfig> | null;
  towerTypes: Record<TowerType, TowerConfig> | null;
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null;
  projectileSize: number;

  isGameConfigLoaded: boolean;
  gameStatus: GameStatus;
  previousStatus: GameStatus | null;
  debug: boolean;
  showSettings: boolean;
  showAlmanac: boolean;
  showLevelPicker: boolean;
  /** The optional "additional data" (run details) panel open flag. */
  showRunDetails: boolean;
  /** The "all available settings" overview open flag. */
  showSettingsOverview: boolean;
  isPageVisible: boolean;
};

type GameStoreActions = {
  setShowSettings: (show: boolean) => void;
  setShowAlmanac: (show: boolean) => void;
  setShowLevelPicker: (show: boolean) => void;
  setShowRunDetails: (show: boolean) => void;
  setShowSettingsOverview: (show: boolean) => void;
  initializeGameState: (config: GameConfigData) => void;
  setGameStatus: (status: GameStore["gameStatus"]) => void;
  setPreviousStatus: (status: GameStore["previousStatus"]) => void;
  setSelectedTowerTypeToPlace: (type: TowerType | null) => void;
  setDebug: (debug: boolean) => void;
  resetGameState: () => void;
  startNewRun: () => void;
  setIsPageVisible: (visible: boolean) => void;
};

type GameStore = GameStoreState & GameStoreActions;

const DEFAULT_STATE: GameStoreState = {
  enemyTypes: null,
  towerTypes: null,
  enemyUpgrades: null,
  selectedTowerTypeToPlace: null,

  isGameConfigLoaded: false,
  previousStatus: null,
  gameStatus: "menu",
  debug: false,
  showSettings: false,
  showAlmanac: false,
  showLevelPicker: false,
  showRunDetails: false,
  showSettingsOverview: false,
  tileSize: 0,
  towerBaseRadius: 0,
  towerHeight: 0,
  towerSellPriceMultiplier: 0,
  pathWidth: 0,
  pathYOffset: 0,
  projectileSize: 0,
  isPageVisible: true,
};

export const useGameStore = create<GameStore>((set) => ({
  ...DEFAULT_STATE,
  isPageVisible: getIsDocumentVisible(),

  initializeGameState: (config: GameConfigData) => {
    const {
      tileSize,
      towerBaseRadius,
      towerHeight,
      towerSellPriceMultiplier,
      enemyTypes,
      towerTypes,
      enemyUpgrades,
      pathWidth,
      pathYOffset,
      projectileSize,
    } = config;

    set({
      tileSize,
      towerBaseRadius,
      towerHeight,
      towerSellPriceMultiplier,
      enemyTypes: enemyTypes as Record<EnemyType, EnemyConfig>,
      towerTypes: towerTypes as Record<TowerType, TowerConfig>,
      enemyUpgrades: enemyUpgrades as Record<
        EnemyUpgradeId,
        EnemyUpgradeConfig
      >,
      pathWidth,
      pathYOffset,
      projectileSize,
      isGameConfigLoaded: true,
    });
  },

  setShowSettings: (show: boolean) => {
    set({ showSettings: show });
  },

  setShowAlmanac: (show: boolean) => {
    set({ showAlmanac: show });
  },

  setShowLevelPicker: (show: boolean) => {
    set({ showLevelPicker: show });
  },

  setShowRunDetails: (show: boolean) => {
    set({ showRunDetails: show });
  },
  setShowSettingsOverview: (show: boolean) => {
    set({ showSettingsOverview: show });
  },

  setGameStatus: (status) => {
    set({ gameStatus: status });
  },

  setPreviousStatus: (status) => {
    set({ previousStatus: status });
  },

  setSelectedTowerTypeToPlace: (type) => {
    set({ selectedTowerTypeToPlace: type });
  },

  setDebug: (debug) => {
    set({ debug });
  },

  resetGameState: () => {
    set({
      ...DEFAULT_STATE,
      isPageVisible: getIsDocumentVisible(),
    });
  },

  startNewRun: () => {
    set({
      selectedTowerTypeToPlace: null,
      previousStatus: null,
      showSettings: false,
      showAlmanac: false,
      showLevelPicker: false,
      showRunDetails: false,
      showSettingsOverview: false,
      gameStatus: "playing",
    });
  },

  setIsPageVisible: (visible: boolean) => {
    set({ isPageVisible: visible });
  },
}));

export const debugSelector = (state: GameStore) => state.debug;
export const showSettingsSelector = (state: GameStore) => state.showSettings;
export const setShowSettingsSelector = (state: GameStore) =>
  state.setShowSettings;
export const showAlmanacSelector = (state: GameStore) => state.showAlmanac;
export const setShowAlmanacSelector = (state: GameStore) =>
  state.setShowAlmanac;
export const showLevelPickerSelector = (state: GameStore) =>
  state.showLevelPicker;
export const setShowLevelPickerSelector = (state: GameStore) =>
  state.setShowLevelPicker;
export const showRunDetailsSelector = (state: GameStore) =>
  state.showRunDetails;
export const setShowRunDetailsSelector = (state: GameStore) =>
  state.setShowRunDetails;
export const showSettingsOverviewSelector = (state: GameStore) =>
  state.showSettingsOverview;
export const setShowSettingsOverviewSelector = (state: GameStore) =>
  state.setShowSettingsOverview;
export const tileSizeSelector = (state: GameStore) => state.tileSize;
export const enemyTypesSelector = (state: GameStore) => state.enemyTypes;
export const pathWidthSelector = (state: GameStore) => state.pathWidth;
export const pathYOffsetSelector = (state: GameStore) => state.pathYOffset;
export const towerTypesSelector = (state: GameStore) => state.towerTypes;
export const projectileSizeSelector = (state: GameStore) =>
  state.projectileSize;
export const enemyUpgradesSelector = (state: GameStore) => state.enemyUpgrades;
export const initializeGameStateSelector = (state: GameStore) =>
  state.initializeGameState;
export const isPageVisibleSelector = (state: GameStore) => state.isPageVisible;
export const selectedTowerTypeToPlaceSelector = (state: GameStore) =>
  state.selectedTowerTypeToPlace;
export const setSelectedTowerTypeToPlaceSelector = (state: GameStore) =>
  state.setSelectedTowerTypeToPlace;
export const gameStatusSelector = (state: GameStore) => state.gameStatus;
export const previousStatusSelector = (state: GameStore) =>
  state.previousStatus;
export const isGameConfigLoadedSelector = (state: GameStore) =>
  state.isGameConfigLoaded;
export const towerHeightSelector = (state: GameStore) => state.towerHeight;
export const towerBaseRadiusSelector = (state: GameStore) =>
  state.towerBaseRadius;
export const towerSellPriceMultiplierSelector = (state: GameStore) =>
  state.towerSellPriceMultiplier;
export const setPreviousStatusSelector = (state: GameStore) =>
  state.setPreviousStatus;
export const setDebugSelector = (state: GameStore) => state.setDebug;
export const resetGameStateSelector = (state: GameStore) =>
  state.resetGameState;
export const startNewRunSelector = (state: GameStore) => state.startNewRun;
export const setIsPageVisibleSelector = (state: GameStore) =>
  state.setIsPageVisible;
