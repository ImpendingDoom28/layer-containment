import { World } from "koota";

import { statsActions } from "../actions/statsActions";
import { requestBaseDefeat } from "../traits/base";
import { IsRun, requestWin, RunStatus } from "../traits/gameRun";
import { gameOverReceipt, gameWonReceipt } from "../traits/event";
import { useGameStore } from "../../stores/useGameStore";

export const runWinSystem = (world: World) => {
  const run = world.queryFirst(IsRun, requestWin);
  if (!run) return;

  // The gate reads the run's live status (the `IsRun` entity's `RunStatus`,
  // the simulation's source of truth), not the frame's: the frame is stamped
  // at the pass start, so a terminal outcome raised earlier in the same pass
  // (the win resolver above) must still be seen — otherwise a same-pass
  // defeat request would re-resolve "playing" and emit a second terminal
  // receipt. The store's `gameStatus` is the view layer's mirror: the sim
  // writes it so the DOM overlays react to the transition.
  if ((run.get(RunStatus) ?? "menu") === "playing") {
    run.set(RunStatus, "won");
    useGameStore.getState().setGameStatus("won");
    // Signal the run ended; the stats system flushes the receipts raised in
    // this same frame so the end screen freezes a complete snapshot.
    statsActions(world).markRunEnded();
    // Raised only on the transition (the scene keeps running after a win, so
    // re-raising per frame would re-emit the SFX); the sink drains it.
    world.spawn(gameWonReceipt());
  }

  run.remove(requestWin);
};

export const runBaseDefeatSystem = (world: World) => {
  const pendingRequests = world.query(requestBaseDefeat);
  if (pendingRequests.length === 0) return;

  // See `runWinSystem`: the live status gate keeps a same-pass win from being
  // overwritten by a defeat resolution.
  const run = world.queryFirst(IsRun);
  if ((run?.get(RunStatus) ?? "menu") === "playing") {
    run?.set(RunStatus, "gameOver");
    useGameStore.getState().setGameStatus("gameOver");
    // Signal the run ended; the stats system flushes the receipts raised in
    // this same frame so the end screen freezes a complete snapshot.
    statsActions(world).markRunEnded();
    // Raised only on the transition (the scene keeps running after defeat, so
    // re-raising per frame would re-emit the SFX); the sink drains it.
    world.spawn(gameOverReceipt());
  }

  for (const entity of pendingRequests) {
    entity.remove(requestBaseDefeat);
  }
};
