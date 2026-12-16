import { useEffect } from "react";
import { useActions } from "koota/react";

import { useGameSystem } from "../../core/hooks/useGameSystem";
import { matchesKeybinding, resolveKeybinding } from "../../core/keybindings";
import { KEYBINDING_BY_KEY } from "../../core/keybindingsConstants";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { useSelectedTower } from "../../core/hooks/useSelectedTower";
import { towerActions } from "../../core/ecs/actions/towerActions";
import { getTowerTypeForShopSlot } from "../../core/utils/towerShopSlot";

const TOWER_SELECT_BINDING_KEYS = [
  "selectTower1",
  "selectTower2",
  "selectTower3",
  "selectTower4",
  "selectTower5",
  "selectTower6",
] as const;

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
  const towerTypes = useGameStore(towerTypesSelector);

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
      } else if (
        gameStatus === "playing" ||
        gameStatus === "paused"
      ) {
        // Tower hotkeys: select the tower bound to the pressed slot (same
        // order the shop renders), or deselect it when it is already selected
        // — mirroring the shop row's click toggle.
        const slotIndex = TOWER_SELECT_BINDING_KEYS.findIndex((bindingKey) =>
          matchesKeybinding(
            resolveKeybinding(keybindings, KEYBINDING_BY_KEY[bindingKey]),
            e
          )
        );
        if (slotIndex !== -1) {
          const towerType = getTowerTypeForShopSlot(towerTypes, slotIndex + 1);
          if (towerType) {
            e.preventDefault();
            setSelectedTowerType(
              selectedTowerType === towerType ? null : towerType
            );
          }
        }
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
    towerTypes,
  ]);

  return null;
};
