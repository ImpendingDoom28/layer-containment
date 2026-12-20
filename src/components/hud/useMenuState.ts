import { useCallback, useEffect, useState } from "react";

import {
  setShowAlmanacSelector,
  setShowLevelPickerSelector,
  setShowSettingsSelector,
  showAlmanacSelector,
  showLevelPickerSelector,
  showSettingsSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useMainMenuIntroStore } from "../../core/stores/useMainMenuIntroStore";

export const useMenuState = () => {
  // The title screen's dismiss key/click happens before the menu mounts, so
  // the menu's own interaction listener never sees it; the intro store
  // carries the "player already interacted" fact across the hand-off.
  const introStarted = useMainMenuIntroStore(
    (state) => state.introStarted
  );
  const [hasInteracted, setHasInteracted] = useState(introStarted);
  const showSettings = useGameStore(showSettingsSelector);
  const showAlmanac = useGameStore(showAlmanacSelector);
  const showLevelPicker = useGameStore(showLevelPickerSelector);
  const setShowSettings = useGameStore(setShowSettingsSelector);
  const setShowAlmanac = useGameStore(setShowAlmanacSelector);
  const setShowLevelPicker = useGameStore(setShowLevelPickerSelector);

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
    setShowSettings(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowSettings]);

  const onOpenAlmanac = useCallback(() => {
    setShowSettings(false);
    setShowLevelPicker(false);
    setShowAlmanac(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowSettings]);

  const onOpenLevelPicker = useCallback(() => {
    setShowSettings(false);
    setShowAlmanac(false);
    setShowLevelPicker(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowSettings]);

  const onCloseAlmanac = useCallback(() => {
    setShowAlmanac(false);
  }, [setShowAlmanac]);

  const onCloseLevelPicker = useCallback(() => {
    setShowLevelPicker(false);
  }, [setShowLevelPicker]);

  const getActiveView = () => {
    if (showSettings) return "settings" as const;
    if (showAlmanac) return "almanac" as const;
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
    showSettings,
    setShowSettings,
    onOpenSettings,
    onOpenAlmanac,
    onOpenLevelPicker,
    onCloseAlmanac,
    onCloseLevelPicker,
    activeView,
  };
};
