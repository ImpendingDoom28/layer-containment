import { useEffect } from "react";
import { useActions, useQueryFirst, useTrait } from "koota/react";

import { useGameSystem } from "../../core/hooks/useGameSystem";
import { matchesKeybinding, resolveKeybinding } from "../../core/keybindings";
import { KEYBINDING_BY_KEY } from "../../core/keybindingsConstants";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { IsRun } from "../../core/ecs/traits/gameRun";
import { Money } from "../../core/ecs/traits/money";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { useSelectedTower } from "../../core/hooks/useSelectedTower";
import { towerActions } from "../../core/ecs/actions/towerActions";
import { getTowerTypeForShopSlot } from "../../core/utils/towerShopSlot";
import { towerShopRowElementId } from "../../core/utils/towerShopRowElementId";
import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../../core/types/enums/events";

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
  // The run's money balance lives on the world (the run entity), like the HUD.
  const runEntity = useQueryFirst(IsRun);
  const money = useTrait(runEntity, Money)?.balance ?? 0;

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
        // Auto-repeat must not toggle or replay the denial feedback while the
        // key is held (the camera handler keeps its own held-key behavior).
        if (e.repeat) {
          return;
        }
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
            if (selectedTowerType === towerType) {
              // Deselecting the already-selected tower is always allowed —
              // even when funds dropped below its cost after a purchase.
              setSelectedTowerType(null);
            } else {
              // An unaffordable tower is never selected: play the same
              // denial feedback the shop button gives (row shake + camera
              // shake + cue), instead of selecting it.
              const cfg = towerTypes?.[towerType];
              if (cfg && money < cfg.cost) {
                gameEvents.emit(GameEvent.UI_ACTION_DENIED, {
                  reason: "insufficient_funds",
                  towerType,
                  elementId: towerShopRowElementId(towerType),
                });
              } else {
                setSelectedTowerType(towerType);
              }
            }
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
    money,
  ]);

  return null;
};
