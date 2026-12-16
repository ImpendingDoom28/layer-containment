import { createActions } from "koota";

import { IsRun, UpgradeStack } from "../traits/gameRun";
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
    // fresh run starts at wave 0 (the initial build phase). The upgrade pick
    // stack rides the run entity too (a fresh run starts empty); it is added
    // explicitly so the run entity always carries it (the wave system's
    // spawn-queue rebuild and the view's `useTrait` read it unconditionally).
    world.spawn(IsRun, WaveCounter({ currentWave: 0 }), UpgradeStack());
  },

  endRun: (): void => {
    for (const entity of world.query(IsRun)) {
      entity.destroy();
    }
  },
}));
