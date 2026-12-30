import { createActions } from "koota";

import { IsRun, RunStatus, UpgradeStack } from "../traits/gameRun";
import { WaveCounter } from "../traits/runProgress";
// eslint-disable-next-line no-restricted-syntax -- Preserves the status mirror during async startup before there is a run entity.
import { useGameStore } from "../../stores/useGameStore";
import type { GameStatus } from "../../types/game";

/**
 * Owns the per-run `IsRun` entity: fresh on run start, destroyed on run end.
 */
export const runActions = createActions((world) => ({
  startRun: (): void => {
    const existing = world.queryFirst(IsRun);
    if (existing) {
      existing.destroy();
    }
    // Spawn-with-value applies `RunStatus("playing")` at spawn, so the first
    // frame never sees the "menu" default.
    world.spawn(
      IsRun,
      WaveCounter({ currentWave: 0 }),
      UpgradeStack(),
      RunStatus("playing")
    );
  },

  /**
   * Sets the run's live status and mirrors it onto the game store in the same
   * call. When no run entity exists yet (the async load window), the mirror is
   * written directly so startup menu requests aren't dropped.
   */
  setRunStatus: (status: GameStatus): void => {
    const run = world.queryFirst(IsRun);
    if (run) {
      run.set(RunStatus, status);
    }
    useGameStore.getState().setGameStatus(status);
  },

  endRun: (): void => {
    for (const entity of world.query(IsRun)) {
      entity.destroy();
    }
  },
}));
