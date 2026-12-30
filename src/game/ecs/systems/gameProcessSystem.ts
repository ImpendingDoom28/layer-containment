import { World } from "koota";

import { runActions } from "../actions/runActions";
import { statsActions } from "../actions/statsActions";
import { requestBaseDefeat } from "../traits/base";
import { IsRun, requestWin, RunStatus } from "../traits/gameRun";
import { gameOverReceipt, gameWonReceipt } from "../traits/event";

export const runWinSystem = (world: World) => {
  const run = world.queryFirst(IsRun, requestWin);
  if (!run) return;

  // The gate reads the live `RunStatus`, not the frame's (stamped at the pass
  // start): a terminal outcome raised earlier in the same pass must still be seen,
  // or a same-pass defeat would emit a second terminal receipt.
  if ((run.get(RunStatus) ?? "menu") === "playing") {
    runActions(world).setRunStatus("won");
    // The stats system flushes this frame's receipts so the end screen is complete.
    statsActions(world).markRunEnded();
    // Raised only on the transition, or the SFX would re-emit per frame.
    world.spawn(gameWonReceipt());
  }

  run.remove(requestWin);
};

export const runBaseDefeatSystem = (world: World) => {
  const pendingRequests = world.query(requestBaseDefeat);
  if (pendingRequests.length === 0) return;

  // See `runWinSystem`: the live status gate.
  const run = world.queryFirst(IsRun);
  if ((run?.get(RunStatus) ?? "menu") === "playing") {
    runActions(world).setRunStatus("gameOver");
    // The stats system flushes this frame's receipts.
    statsActions(world).markRunEnded();
    // Raised only on the transition.
    world.spawn(gameOverReceipt());
  }

  for (const entity of pendingRequests) {
    entity.remove(requestBaseDefeat);
  }
};
