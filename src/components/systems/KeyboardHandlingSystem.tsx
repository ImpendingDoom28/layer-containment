import { useEffect } from "react";
import { useActions } from "koota/react";

import { useGameSystem } from "../../core/hooks/useGameSystem";
import { matchesKeybinding, resolveKeybinding } from "../../core/keybindings";
import { KEYBINDING_BY_KEY } from "../../core/keybindingsConstants";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { useSelectedTower } from "../../core/hooks/useSelectedTower";
import { towerActions } from "../../core/ecs/actions/towerActions";

type KeyboardHandlingSystemProps = {
  onGameMenuEscape: () => void;
};

export const KeyboardHandlingSystem = ({
  onGameMenuEscape,
}: KeyboardHandlingSystemProps) => {
  const selectedTowerType = useGameStore(selectedTowerTypeToPlaceSelector);
  const setSelectedTowerType = useGameStore(
    setSelectedTowerTypeToPlaceSelector
  );

  const keybindings = useSettingsStore(keybindingsSelector);

  const { gameStatus, pauseGame, openGameMenu, toggleDebug } = useGameSystem();

  const selectedTower = useSelectedTower();
  const { selectTower } = useActions(towerActions);

  // Game controls
  useEffect(() => {
    if (gameStatus === "menu") {
      return;
    }

    const handleKeyPress = (e: KeyboardEvent) => {
      if (
        matchesKeybinding(
          resolveKeybinding(keybindings, KEYBINDING_BY_KEY.menu),
          e
        )
      ) {
        if (gameStatus === "gameMenu") {
          onGameMenuEscape();
        } else if (selectedTowerType) {
          setSelectedTowerType(null);
        } else if (selectedTower) {
          selectTower(null);
        } else if (gameStatus === "playing" || gameStatus === "paused") {
          openGameMenu();
        }
      } else if (
        matchesKeybinding(
          resolveKeybinding(keybindings, KEYBINDING_BY_KEY.pause),
          e
        )
      ) {
        e.preventDefault();
        if (gameStatus === "playing" || gameStatus === "paused") {
          pauseGame();
        }
      } else if (
        matchesKeybinding(
          resolveKeybinding(keybindings, KEYBINDING_BY_KEY.toggleDebug),
          e
        )
      ) {
        e.preventDefault();
        e.stopPropagation();
        toggleDebug();
      }
    };

    globalThis.addEventListener("keydown", handleKeyPress);
    return () => globalThis.removeEventListener("keydown", handleKeyPress);
  }, [
    selectedTowerType,
    selectedTower,
    gameStatus,
    onGameMenuEscape,
    pauseGame,
    openGameMenu,
    setSelectedTowerType,
    selectTower,
    toggleDebug,
    keybindings,
  ]);

  return null;
};
