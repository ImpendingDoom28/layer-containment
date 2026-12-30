import { useCallback, useEffect, useLayoutEffect } from "react";
import {
  getShouldStopMovement,
  shouldPauseForTabHidden,
} from "../getShouldStopMovement";
import {
  debugSelector,
  initializeGameStateSelector,
  isGameConfigLoadedSelector,
  isPageVisibleSelector,
  previousStatusSelector,
  setDebugSelector,
  setIsPageVisibleSelector,
  setPreviousStatusSelector,
  setShowSettingsSelector,
  useGameStore,
} from "../stores/useGameStore";
import { loadGameConfig } from "../../game/configs/gameConfig";
import { getCanPause } from "../getCanPause";
import {
  pauseWhenTabHiddenSelector,
  useSettingsStore,
} from "../stores/useSettingsStore";
import { useActions, useQueryFirst, useTrait } from "koota/react";

import {
  IsRun,
  RunStatus,
  type RunStatusData,
} from "../../game/ecs/traits/gameRun";
import { runActions } from "../../game/ecs/actions/runActions";
import { IsWaveState, WaveReadiness } from "../../game/ecs/traits/wave";
import { gameEvents } from "../../shared/eventEmitter";
import { GameEvent } from "../../game/types/enums/events";

export const useGameSystem = () => {
  const gameStatus = (useTrait(useQueryFirst(IsRun), RunStatus) ??
    "menu") as RunStatusData;
  const previousStatus = useGameStore(previousStatusSelector);
  const debug = useGameStore(debugSelector);
  const isGameConfigLoaded = useGameStore(isGameConfigLoadedSelector);
  const isPageVisible = useGameStore(isPageVisibleSelector);
  const setPreviousStatus = useGameStore(setPreviousStatusSelector);
  const setDebug = useGameStore(setDebugSelector);
  const setShowSettings = useGameStore(setShowSettingsSelector);

  const pauseWhenTabHidden = useSettingsStore(pauseWhenTabHiddenSelector);

  const { setRunStatus } = useActions(runActions);

  const waveStateEntity = useQueryFirst(IsWaveState);
  const waveReadiness = useTrait(waveStateEntity, WaveReadiness);
  const nextWaveReady = waveReadiness?.nextWaveReady ?? true;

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
  // The camera locks for the simulation's states except paused.
  const shouldLockCamera =
    shouldDisableControls ||
    shouldPauseForTabHidden(isPageVisible, pauseWhenTabHidden);

  const canPause = getCanPause(gameStatus, nextWaveReady);

  const pauseGame = useCallback(() => {
    if (gameStatus === "playing" && !canPause) {
      return;
    }
    if (gameStatus === "playing") {
      setRunStatus("paused");
      gameEvents.emit(GameEvent.GAME_PAUSED, { gamePausedType: "pause" });
    } else if (gameStatus === "paused") {
      setRunStatus("playing");
      gameEvents.emit(GameEvent.GAME_RESUMED, { gameResumedType: "resume" });
    }
  }, [setRunStatus, gameStatus, canPause]);

  const openGameMenu = useCallback(() => {
    setShowSettings(false);
    setPreviousStatus(gameStatus);
    setRunStatus("gameMenu");
  }, [gameStatus, setRunStatus, setPreviousStatus, setShowSettings]);

  const closeGameMenu = useCallback(() => {
    setRunStatus(previousStatus ?? "playing");
  }, [setRunStatus, previousStatus]);

  const toggleDebug = useCallback(() => {
    setDebug(!debug);
  }, [debug, setDebug]);

  return {
    // State.
    gameStatus,
    shouldDisableControls,
    shouldStopMovement,
    shouldLockCamera,
    canPause,
    debug,
    isGameConfigLoaded,

    // Actions.
    pauseGame,
    openGameMenu,
    closeGameMenu,
    toggleDebug,
  };
};

export type GameState = ReturnType<typeof useGameSystem>;

export const useGameBootstrap = () => {
  const isGameConfigLoaded = useGameStore(isGameConfigLoadedSelector);
  const initializeGameState = useGameStore(initializeGameStateSelector);
  const setIsPageVisible = useGameStore(setIsPageVisibleSelector);
  useLayoutEffect(() => {
    const onVisibilityChange = () => {
      setIsPageVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [setIsPageVisible]);

  useEffect(() => {
    if (isGameConfigLoaded) return;

    let active = true;
    const loadConfig = async () => {
      const config = await loadGameConfig();
      if (active) initializeGameState(config);
    };

    void loadConfig();
    return () => {
      active = false;
    };
  }, [isGameConfigLoaded, initializeGameState]);
};
