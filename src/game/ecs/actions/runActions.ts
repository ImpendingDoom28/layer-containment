import { createActions } from "koota";

import { IsRun, RunStatus, UpgradeStack } from "../traits/gameRun";
import { WaveCounter } from "../traits/runProgress";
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

  setRunStatus: (status: GameStatus): void => {
    world.queryFirst(IsRun)?.set(RunStatus, status);
  },

  endRun: (): void => {
    for (const entity of world.query(IsRun)) {
      entity.destroy();
    }
  },
}));
