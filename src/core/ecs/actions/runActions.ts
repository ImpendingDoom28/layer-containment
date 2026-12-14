import { createActions } from "koota";

import { IsRun } from "../traits/gameRun";
import { WaveCounter } from "../traits/runProgress";

/**
 * Owns the per-run `IsRun` entity: a fresh one on run start, destroyed on run
 * end (with any dangling `requestWin` — the win request only matters while the
 * run is live). Same shape as `statsActions.startRunStats` / `endRunStats`.
 */
export const runActions = createActions((world) => ({
  startRun: (): void => {
    const existing = world.queryFirst(IsRun);
    if (existing) {
      existing.destroy();
    }
    // The run's wave progress (the wave counter) rides the run entity: a
    // fresh run starts at wave 0 (the initial build phase).
    world.spawn(IsRun, WaveCounter({ currentWave: 0 }));
  },

  endRun: (): void => {
    for (const entity of world.query(IsRun)) {
      entity.destroy();
    }
  },
}));
