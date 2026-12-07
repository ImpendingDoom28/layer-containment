import { createActions } from "koota";

import { IsRun } from "../traits/gameRun";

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
    world.spawn(IsRun);
  },

  endRun: (): void => {
    for (const entity of world.query(IsRun)) {
      entity.destroy();
    }
  },
}));
