import { armReveal } from "../../game/ecs/systems/revealSystem";
import { createLoadGuard } from "../../game/session/loadGuard";
import { FC, useEffect, useLayoutEffect, useState } from "react";
import { useWorld } from "koota/react";

import {
  initializeLevelStateSelector,
  isLevelConfigLoadedSelector,
  levelLoadErrorSelector,
  levelLoadRetryTokenSelector,
  resetLevelStateSelector,
  setLevelLoadErrorSelector,
  useLevelStore,
} from "../../app/stores/useLevelStore";
import {
  type LevelConfigData,
  type LevelConfigFiles,
  loadLevelConfigFile,
} from "../../game/configs/levelConfig";
import { tileSizeSelector, useGameStore } from "../../app/stores/useGameStore";

type LevelSystemProps = {
  levelName?: LevelConfigFiles;
  onLevelLoaded?: (config: LevelConfigData) => void;
};

export const LevelSystem: FC<LevelSystemProps> = ({
  levelName,
  onLevelLoaded,
}) => {
  const tileSize = useGameStore(tileSizeSelector);
  const initializeLevelState = useLevelStore(initializeLevelStateSelector);
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);
  const levelLoadError = useLevelStore(levelLoadErrorSelector);
  const levelLoadRetryToken = useLevelStore(levelLoadRetryTokenSelector);
  const resetLevelState = useLevelStore(resetLevelStateSelector);
  const setLevelLoadError = useLevelStore(setLevelLoadErrorSelector);
  const world = useWorld();
  const [loads] = useState(createLoadGuard);

  useLayoutEffect(() => {
    if (!levelName) return;

    loads.cancel();
    resetLevelState(world);
  }, [levelName, resetLevelState, world, loads]);

  useEffect(() => {
    // A failed load records `levelLoadError`, which the UI surfaces with a
    // retry; the effect re-arms when the error is cleared.
    if (!levelName || isLevelConfigLoaded || levelLoadError || tileSize <= 0)
      return;

    const isCurrent = loads.begin();

    const loadLevelData = async (): Promise<void> => {
      try {
        const levelData = await loadLevelConfigFile(levelName);
        if (!isCurrent()) return;

        initializeLevelState(world, levelData, tileSize);
        onLevelLoaded?.(levelData);
        if (levelName === "level_main") armReveal(world);
      } catch (error) {
        if (!isCurrent()) return;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Failed to initialize level "${levelName}".`, error);
        setLevelLoadError(message);
      }
    };

    void loadLevelData();

    return () => {
      if (isCurrent()) loads.cancel();
    };
  }, [
    loads,
    initializeLevelState,
    isLevelConfigLoaded,
    levelLoadError,
    levelLoadRetryToken,
    levelName,
    onLevelLoaded,
    setLevelLoadError,
    tileSize,
    world,
  ]);

  return null;
};
