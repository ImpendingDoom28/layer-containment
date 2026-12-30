import type { PlayableLevelId } from "../game/configs/playableLevels";
import { loadDifficultyConfig } from "../game/configs/difficultyConfig";
import { runEventSink } from "../game/ecs/systems/eventSinkSystem";
import { getLevelIndex, markLevelBeaten } from "./persistence/levelProgression";
import { createGameSession } from "../game/session/gameSession";
import { createSimClock } from "./simClock";
import type { GameSessionDependencies } from "../game/session/types";
import { useGameStore } from "./stores/useGameStore";
import { useLevelStore } from "./stores/useLevelStore";
import { saveDifficultySelector, useSaveStore } from "./stores/useSaveStore";

export const createAppSession = ({
  world,
  loadLevel,
}: Pick<GameSessionDependencies, "world" | "loadLevel">) =>
  createGameSession({
    world,
    loadLevel,
    clock: createSimClock({ world }),
    getConfig: useGameStore.getState,
    loadDifficulty: async () => {
      const id = saveDifficultySelector(useSaveStore.getState());
      return (await loadDifficultyConfig())[id];
    },
    onStart: () => useGameStore.getState().resetRunUI(),
    onEnd: () => useGameStore.getState().resetRunUI(),
    onWin: (id) => {
      const index = getLevelIndex(id as PlayableLevelId);
      if (index >= 0) markLevelBeaten(index);
    },
    resetLevel: (world) => useLevelStore.getState().resetLevelState(world),
    initializeLevel: (...args) =>
      useLevelStore.getState().initializeLevelState(...args),
    publishMoneyEvents: true,
    drainEvents: (world) =>
      runEventSink(world, useSaveStore.getState().discoverEnemy),
  });
