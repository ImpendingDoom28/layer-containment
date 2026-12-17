import { useCallback, useEffect, useLayoutEffect } from "react";
import {
  getShouldStopMovement,
  shouldPauseForTabHidden,
} from "../getShouldStopMovement";
import {
  debugSelector,
  gameStatusSelector,
  initializeGameStateSelector,
  isGameConfigLoadedSelector,
  isPageVisibleSelector,
  previousStatusSelector,
  setDebugSelector,
  setGameStatusSelector,
  setIsPageVisibleSelector,
  setPreviousStatusSelector,
  setShowSettingsSelector,
  useGameStore,
} from "../stores/useGameStore";
import { loadGameConfig } from "../configs/gameConfig";
import { getCanPause } from "../getCanPause";
import {
  pauseWhenTabHiddenSelector,
  useSettingsStore,
} from "../stores/useSettingsStore";
import { useActions, useQueryFirst, useTrait } from "koota/react";

import { runActions } from "../ecs/actions/runActions";
import { IsWaveState, WaveReadiness } from "../ecs/traits/wave";
import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../types/enums/events";

export const useGameSystem = () => {
  const gameStatus = useGameStore(gameStatusSelector);
  const previousStatus = useGameStore(previousStatusSelector);
  const debug = useGameStore(debugSelector);
  const isGameConfigLoaded = useGameStore(isGameConfigLoadedSelector);
  const isPageVisible = useGameStore(isPageVisibleSelector);
  const setGameStatus = useGameStore(setGameStatusSelector);
  const setPreviousStatus = useGameStore(setPreviousStatusSelector);
  const setDebug = useGameStore(setDebugSelector);
  const initializeGameState = useGameStore(initializeGameStateSelector);
  const setIsPageVisible = useGameStore(setIsPageVisibleSelector);
  const setShowSettings = useGameStore(setShowSettingsSelector);

  const pauseWhenTabHidden = useSettingsStore(pauseWhenTabHiddenSelector);

  // The run's live status lives on the world (the `IsRun` entity's
  // `RunStatus`, the simulation's source of truth); the store's `gameStatus`
  // is the DOM view layer's mirror. The pause / game-menu transitions write
  // both so the sim gates and the overlays react to the same change.
  const { setRunStatus } = useActions(runActions);

  const setRunAndStoreStatus = useCallback(
    (status: Parameters<typeof setRunStatus>[0]) => {
      setRunStatus(status);
      setGameStatus(status);
    },
    [setRunStatus, setGameStatus]
  );

  // The pause gate reads the wave system's published readiness flag straight
  // from the world (the wave-state entity), not the old wave store.
  const waveStateEntity = useQueryFirst(IsWaveState);
  const waveReadiness = useTrait(waveStateEntity, WaveReadiness);
  const nextWaveReady = waveReadiness?.nextWaveReady ?? true;

  useLayoutEffect(() => {
    const onVisibilityChange = () => {
      setIsPageVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [setIsPageVisible]);

  const shouldDisableControls =
    gameStatus === "gameOver" ||
    gameStatus === "won" ||
    gameStatus === "gameMenu";
  const shouldStopMovement = getShouldStopMovement(
    gameStatus,
    shouldDisableControls,
    isPageVisible,
    pauseWhenTabHidden
  );
  // The camera locks for the same states as the simulation, except paused —
  // while paused the frame is held but the player should still be able to
  // orbit and pan it to inspect the board.
  const shouldLockCamera =
    shouldDisableControls ||
    shouldPauseForTabHidden(isPageVisible, pauseWhenTabHidden);

  // Load game config
  useEffect(() => {
    if (isGameConfigLoaded) return;

    const loadConfig = async () => {
      const config = await loadGameConfig();
      initializeGameState(config);
    };

    loadConfig();
  }, [isGameConfigLoaded, initializeGameState]);

  const canPause = getCanPause(gameStatus, nextWaveReady);

  const pauseGame = useCallback(() => {
    if (gameStatus === "playing" && !canPause) {
      // Pausing is disabled while waiting for the next wave.
      return;
    }
    if (gameStatus === "playing") {
      setRunAndStoreStatus("paused");
      gameEvents.emit(GameEvent.GAME_PAUSED, { gamePausedType: "pause" });
    } else if (gameStatus === "paused") {
      setRunAndStoreStatus("playing");
      gameEvents.emit(GameEvent.GAME_RESUMED, { gameResumedType: "resume" });
    }
  }, [setRunAndStoreStatus, gameStatus, canPause]);

  const openGameMenu = useCallback(() => {
    setShowSettings(false);
    setPreviousStatus(gameStatus);
    setRunAndStoreStatus("gameMenu");
  }, [gameStatus, setRunAndStoreStatus, setPreviousStatus, setShowSettings]);

  const closeGameMenu = useCallback(() => {
    setRunAndStoreStatus(previousStatus ?? "playing");
  }, [setRunAndStoreStatus, previousStatus]);

  const toggleDebug = useCallback(() => {
    setDebug(!debug);
  }, [debug, setDebug]);

  return {
    // State
    gameStatus,
    shouldDisableControls,
    shouldStopMovement,
    shouldLockCamera,
    canPause,
    debug,
    isGameConfigLoaded,

    // Actions
    pauseGame,
    openGameMenu,
    closeGameMenu,
    toggleDebug,
  };
};

export type GameState = ReturnType<typeof useGameSystem>;
