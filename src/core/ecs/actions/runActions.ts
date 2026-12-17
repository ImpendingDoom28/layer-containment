import { createActions } from "koota";

import { IsRun, RunStatus, UpgradeStack } from "../traits/gameRun";
import { WaveCounter } from "../traits/runProgress";
import type { GameStatus } from "../../types/game";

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
    // The run's live status (the simulation's source of truth for "may the
    // systems resolve gameplay") rides the run entity: a fresh run starts
    // "playing". The AoS spawn-with-value syntax (`RunStatus("playing")`)
    // applies the value at spawn, so the first frame never sees the "menu"
    // default.
    world.spawn(
      IsRun,
      WaveCounter({ currentWave: 0 }),
      UpgradeStack(),
      RunStatus("playing")
    );
  },

  /** Sets the run's live status on the run entity (a no-op when no run). */
  setRunStatus: (status: GameStatus): void => {
    const run = world.queryFirst(IsRun);
    if (!run) return;
    run.set(RunStatus, status);
  },

  endRun: (): void => {
    for (const entity of world.query(IsRun)) {
      entity.destroy();
    }
  },
}));
