import { FC, useEffect, useLayoutEffect, useRef } from "react";
import { useWorld } from "koota/react";

import {
  initializeLevelStateSelector,
  isLevelConfigLoadedSelector,
  levelLoadErrorSelector,
  levelLoadRetryTokenSelector,
  resetLevelStateSelector,
  setLevelLoadErrorSelector,
  useLevelStore,
} from "../../core/stores/useLevelStore";
import {
  type LevelConfigFiles,
  loadLevelConfigFile,
} from "../../core/configs/levelConfig";
import { tileSizeSelector, useGameStore } from "../../core/stores/useGameStore";

export const LevelSystem: FC<{ levelName?: LevelConfigFiles }> = ({
  levelName,
}) => {
  const tileSize = useGameStore(tileSizeSelector);
  const initializeLevelState = useLevelStore(initializeLevelStateSelector);
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);
  const levelLoadError = useLevelStore(levelLoadErrorSelector);
  const levelLoadRetryToken = useLevelStore(levelLoadRetryTokenSelector);
  const resetLevelState = useLevelStore(resetLevelStateSelector);
  const setLevelLoadError = useLevelStore(setLevelLoadErrorSelector);
  const world = useWorld();
  const loadGenerationRef = useRef(0);

  useLayoutEffect(() => {
    if (!levelName) return;

    loadGenerationRef.current += 1;
    resetLevelState(world);
  }, [levelName, resetLevelState, world]);

  useEffect(() => {
    // A failed load records `levelLoadError`, which the UI surfaces with a
    // retry; the effect re-arms when the error is cleared.
    if (!levelName || isLevelConfigLoaded || levelLoadError || tileSize <= 0)
      return;

    const generation = loadGenerationRef.current;
    let cancelled = false;

    const loadLevelData = async (): Promise<void> => {
      try {
        const levelData = await loadLevelConfigFile(levelName);
        if (cancelled || generation !== loadGenerationRef.current) return;

        initializeLevelState(world, levelData, tileSize);
      } catch (error) {
        if (cancelled || generation !== loadGenerationRef.current) return;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Failed to initialize level "${levelName}".`, error);
        setLevelLoadError(message);
      }
    };

    void loadLevelData();

    return () => {
      cancelled = true;
      if (generation === loadGenerationRef.current) {
        loadGenerationRef.current += 1;
      }
    };
  }, [
    initializeLevelState,
    isLevelConfigLoaded,
    levelLoadError,
    levelLoadRetryToken,
    levelName,
    setLevelLoadError,
    tileSize,
    world,
  ]);

  return null;
};
