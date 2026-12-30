import type { GameStatus } from "../game/types/game";

export const shouldPauseForTabHidden = (
  isPageVisible: boolean,
  pauseWhenTabHidden: boolean
): boolean => pauseWhenTabHidden && !isPageVisible;

export const getShouldStopMovement = (
  gameStatus: GameStatus,
  shouldDisableControls: boolean,
  isPageVisible: boolean,
  pauseWhenTabHidden: boolean
): boolean => {
  return (
    shouldDisableControls ||
    gameStatus === "paused" ||
    shouldPauseForTabHidden(isPageVisible, pauseWhenTabHidden)
  );
};
