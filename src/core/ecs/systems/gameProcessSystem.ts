import { World } from "koota";

import { statsActions } from "../actions/statsActions";
import { requestBaseDefeat } from "../traits/base";
import { IsRun, requestWin } from "../traits/gameRun";
import { gameOverReceipt, gameWonReceipt } from "../traits/event";
import { useGameStore } from "../../stores/useGameStore";

export const runWinSystem = (world: World) => {
  const run = world.queryFirst(IsRun, requestWin);
  if (!run) return;

  const gameStore = useGameStore.getState();
  // The gate reads the store's live status, not the frame's: the frame is
  // stamped at the pass start, so a terminal outcome raised earlier in the
  // same pass (the win resolver above) must still be seen — otherwise a
  // same-pass defeat request would re-resolve "playing" and emit a second
  // terminal receipt.
  if (gameStore.gameStatus === "playing") {
    gameStore.setGameStatus("won");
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

  const gameStore = useGameStore.getState();
  // See `runWinSystem`: the live status gate keeps a same-pass win from
  // being overwritten by a defeat resolution.
  if (gameStore.gameStatus === "playing") {
    gameStore.setGameStatus("gameOver");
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
