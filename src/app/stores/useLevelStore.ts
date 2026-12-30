import { create } from "zustand";
import type { World } from "koota";

import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../../game/types/game";
import type { LevelConfigData } from "../../game/configs/levelConfig";
import { clearLevel, prepareLevel } from "../../game/session/levelState";
import { gameEvents } from "../../shared/eventEmitter";
import { GameEvent } from "../../game/types/enums/events";
import { useGameStore } from "./useGameStore";

type LevelStoreState = {
  isLevelConfigLoaded: boolean;
  /** Set when the level config load failed; the UI shows an error with a retry. */
  levelLoadError: string | null;
  /** Bumped on retry to restart a failed level load. */
  levelLoadRetryToken: number;
  /**
   * Id of the in-progress load. Monotonic — never reset by `resetLevelState` — so
   * `CometStrike` can tell a fresh load from a stale one.
   */
  levelEnterRun: number;
};

type LevelStoreActions = {
  resetLevelState: (world: World) => void;
  setLevelLoadError: (error: string | null) => void;
  retryLevelLoad: () => void;
  initializeLevelState: (
    world: World,
    levelData: LevelConfigData,
    tileSize: number,
    runtime?: LevelRuntimeConfig
  ) => void;
};

/**
 * Difficulty-transformed runtime slice published alongside the level config.
 * Absent = the raw game config (ambient/testing/stress load paths).
 */
export type LevelRuntimeConfig = {
  enemyTypes: Record<EnemyType, EnemyConfig>;
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig>;
  fullRefund: boolean;
};

type LevelStore = LevelStoreState & LevelStoreActions;

const DEFAULT_STATE: LevelStoreState = {
  isLevelConfigLoaded: false,
  levelLoadError: null,
  levelLoadRetryToken: 0,
  levelEnterRun: 0,
};

export const useLevelStore = create<LevelStore>((set) => ({
  ...DEFAULT_STATE,

  initializeLevelState: (
    world,
    levelData: LevelConfigData,
    tileSize: number,
    runtime?: LevelRuntimeConfig
  ) => {
    const game = useGameStore.getState();
    const levelRun = useLevelStore.getState().levelEnterRun + 1;
    const portalPositions = prepareLevel(world, levelData, levelRun, {
      ...game,
      tileSize,
      fullRefund: true,
      ...runtime,
    });
    // The store keeps only the load's lifecycle flags; all level data lives on `IsLevel`.
    set({ isLevelConfigLoaded: true, levelEnterRun: levelRun });

    gameEvents.emit(GameEvent.LEVEL_ENTERED, {
      run: levelRun,
      portalPositions,
    });
  },

  setLevelLoadError: (error) => {
    set({ levelLoadError: error });
  },

  retryLevelLoad: () => {
    // Clearing the error re-arms the load effect; the token bump covers retrying while
    // the previous attempt is still in flight.
    set((state) => ({
      levelLoadError: null,
      levelLoadRetryToken: state.levelLoadRetryToken + 1,
    }));
  },

  resetLevelState: (world) => {
    clearLevel(world);
    set((state) => ({
      ...DEFAULT_STATE,
      // Monotonic across resets so a restart replays the comet reveal on the same level.
      levelEnterRun: state.levelEnterRun,
    }));
  },
}));

export const initializeLevelStateSelector = (state: LevelStore) =>
  state.initializeLevelState;
export const isLevelConfigLoadedSelector = (state: LevelStore) =>
  state.isLevelConfigLoaded;
export const levelLoadErrorSelector = (state: LevelStore) =>
  state.levelLoadError;
export const levelLoadRetryTokenSelector = (state: LevelStore) =>
  state.levelLoadRetryToken;
export const setLevelLoadErrorSelector = (state: LevelStore) =>
  state.setLevelLoadError;
export const retryLevelLoadSelector = (state: LevelStore) =>
  state.retryLevelLoad;
export const resetLevelStateSelector = (state: LevelStore) =>
  state.resetLevelState;
