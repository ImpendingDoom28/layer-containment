import { createActions } from "koota";

import { IsRun, RunStatus, UpgradeStack } from "../traits/gameRun";
import { WaveCounter } from "../traits/runProgress";
import { useGameStore } from "../../stores/useGameStore";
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
    // The store's `gameStatus` mirror is established by `startNewRun` (the
    // lifecycle write that runs before this spawn); every later status
    // transition goes through `setRunStatus` — the single projection that
    // keeps the world and the store in sync.
    world.spawn(
      IsRun,
      WaveCounter({ currentWave: 0 }),
      UpgradeStack(),
      RunStatus("playing")
    );
  },

  /**
   * Sets the run's live status — the single projection between the world and
   * the DOM view layer. Writes the `IsRun` entity's `RunStatus` (the
   * simulation's source of truth) and mirrors it onto the game store's
   * `gameStatus` (the DOM overlays' reactive source) in the same call, so the
   * sim gates and the overlays move together. When no run entity exists yet
   * (the async level load window, before `startRun` spawns `IsRun`), the
   * mirror is written directly: the menu states have no world counterpart, so
   * a menu request raised during startup (e.g. Escape before the run entity
   * lands) is still recorded instead of dropped.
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
