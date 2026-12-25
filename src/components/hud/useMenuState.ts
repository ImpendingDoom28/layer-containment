import { useCallback, useEffect, useState } from "react";

import {
  setShowAlmanacSelector,
  setShowLevelPickerSelector,
  setShowProfilesSelector,
  setShowSettingsSelector,
  showAlmanacSelector,
  showLevelPickerSelector,
  showProfilesSelector,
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
  const showProfiles = useGameStore(showProfilesSelector);
  const setShowSettings = useGameStore(setShowSettingsSelector);
  const setShowAlmanac = useGameStore(setShowAlmanacSelector);
  const setShowLevelPicker = useGameStore(setShowLevelPickerSelector);
  const setShowProfiles = useGameStore(setShowProfilesSelector);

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
    setShowProfiles(false);
    setShowSettings(true);
  }, [setShowAlmanac, setShowLevelPicker, setShowProfiles, setShowSettings]);

  const onOpenAlmanac = useCallback(() => {
    setShowSettings(false);
    setShowLevelPicker(false);
    setShowProfiles(false);
    setShowAlmanac(true);
  }, [setShowSettings, setShowLevelPicker, setShowProfiles, setShowAlmanac]);

  // Play opens the profile (save slot) screen first; the sector list follows
  // from there (a new profile picks its difficulty during creation).
  const onOpenLevelPicker = useCallback(() => {
    setShowSettings(false);
    setShowAlmanac(false);
    setShowProfiles(true);
  }, [setShowSettings, setShowAlmanac, setShowProfiles]);

  const onCloseAlmanac = useCallback(() => {
    setShowAlmanac(false);
  }, [setShowAlmanac]);

  const onCloseLevelPicker = useCallback(() => {
    setShowLevelPicker(false);
  }, [setShowLevelPicker]);

  const onCloseProfiles = useCallback(() => {
    setShowProfiles(false);
  }, [setShowProfiles]);

  const getActiveView = () => {
    if (showSettings) return "settings" as const;
    if (showAlmanac) return "almanac" as const;
    if (showProfiles) return "profiles" as const;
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
    showProfiles,
    setShowProfiles,
    showSettings,
    setShowSettings,
    onOpenSettings,
    onOpenAlmanac,
    onOpenLevelPicker,
    onCloseAlmanac,
    onCloseLevelPicker,
    onCloseProfiles,
    activeView,
  };
};