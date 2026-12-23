import { useCallback, useEffect, useState } from "react";

import {
  setShowAlmanacSelector,
  setShowDifficultySelector,
  setShowLevelPickerSelector,
  setShowSettingsSelector,
  showAlmanacSelector,
  showDifficultySelector,
  showLevelPickerSelector,
  showSettingsSelector,
  useGameStore,
} from "../../core/stores/useGameStore";

export const useMenuState = () => {
  const [hasInteracted, setHasInteracted] = useState(false);
  const showSettings = useGameStore(showSettingsSelector);
  const showAlmanac = useGameStore(showAlmanacSelector);
  const showLevelPicker = useGameStore(showLevelPickerSelector);
  const showDifficulty = useGameStore(showDifficultySelector);
  const setShowSettings = useGameStore(setShowSettingsSelector);
  const setShowAlmanac = useGameStore(setShowAlmanacSelector);
  const setShowLevelPicker = useGameStore(setShowLevelPickerSelector);
  const setShowDifficulty = useGameStore(setShowDifficultySelector);

  useEffect(() => {
    const onInteraction = () => {
      if (!hasInteracted) {
        setHasInteracted(true);
      }
    };

    globalThis.addEventListener("mousedown", onInteraction, { once: true });
    globalThis.addEventListener("keydown", onInteraction, { once: true });
    globalThis.addEventListener("touchstart", onInteraction, { once: true });

    return () => {
      globalThis.removeEventListener("mousedown", onInteraction);
      globalThis.removeEventListener("keydown", onInteraction);
      globalThis.removeEventListener("touchstart", onInteraction);
    };
  }, [hasInteracted]);

  const onOpenSettings = useCallback(() => {
    setShowAlmanac(false);
    setShowLevelPicker(false);
    setShowDifficulty(false);
    setShowSettings(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowDifficulty, setShowSettings]);

  const onOpenAlmanac = useCallback(() => {
    setShowSettings(false);
    setShowLevelPicker(false);
    setShowDifficulty(false);
    setShowAlmanac(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowDifficulty, setShowSettings]);

  // Play opens the difficulty screen first; the sector list follows.
  const onOpenLevelPicker = useCallback(() => {
    setShowSettings(false);
    setShowAlmanac(false);
    setShowDifficulty(true);
  }, [setShowAlmanac, setShowDifficulty, setShowSettings]);

  const onOpenDifficulty = useCallback(() => {
    setShowSettings(false);
    setShowAlmanac(false);
    setShowLevelPicker(false);
    setShowDifficulty(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowDifficulty, setShowSettings]);

  const onCloseAlmanac = useCallback(() => {
    setShowAlmanac(false);
  }, [setShowAlmanac]);

  const onCloseLevelPicker = useCallback(() => {
    setShowLevelPicker(false);
  }, [setShowLevelPicker]);

  const onCloseDifficulty = useCallback(() => {
    setShowDifficulty(false);
  }, [setShowDifficulty]);

  const getActiveView = () => {
    if (showSettings) return "settings" as const;
    if (showAlmanac) return "almanac" as const;
    if (showDifficulty) return "difficulty" as const;
    if (showLevelPicker) return "levelPicker" as const;
    return "menu" as const;
  };

  const activeView = getActiveView();

  return {
    hasInteracted,
    showAlmanac,
    setShowAlmanac,
    showLevelPicker,
    setShowLevelPicker,
    showDifficulty,
    setShowDifficulty,
    showSettings,
    setShowSettings,
    onOpenSettings,
    onOpenAlmanac,
    onOpenLevelPicker,
    onOpenDifficulty,
    onCloseAlmanac,
    onCloseLevelPicker,
    onCloseDifficulty,
    activeView,
  };
};
