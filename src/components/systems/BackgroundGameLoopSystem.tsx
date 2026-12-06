import { useEffect, type FC } from "react";
import { useStore } from "@react-three/fiber";

import BackgroundTickerWorker from "../../core/workers/backgroundTicker.worker?worker";
import { useGameStore } from "../../core/stores/useGameStore";
import { useSettingsStore } from "../../core/stores/useSettingsStore";
import type { GameSessionController } from "../../core/session/types";

type BackgroundGameLoopSystemProps = {
  session: GameSessionController;
};

/**
 * System for the game to continue running in the background (when the page is
 * out of focus), only while the "pause when tab hidden" setting is off.
 *
 * The web worker posts a tick every `BACKGROUND_TICK_INTERVAL_MS`; on each tick
 * this system drives the session's own simulation clock directly (no R3F
 * `advance()`) — the simulation is owned by the session, not the React frame
 * loop. It advances the scene's shared wall clock (the three.js `Clock`) by the
 * tick so the view's effective time and the simulation stay in one time domain,
 * then hands the tick to `session.clock`, which sub-ticks and runs the
 * simulation steps. The R3F store is used only to reach that shared clock, not
 * to schedule frames.
 */
export const BackgroundGameLoopSystem: FC<BackgroundGameLoopSystemProps> = ({
  session,
}) => {
  const rootStore = useStore();

  useEffect(() => {
    const worker = new BackgroundTickerWorker();

    const syncTicker = () => {
      const shouldRun =
        document.visibilityState === "hidden" &&
        !useSettingsStore.getState().pauseWhenTabHidden;

      worker.postMessage(shouldRun ? "start" : "stop");
    };

    worker.addEventListener("message", () => {
      const isPageVisible = useGameStore.getState().isPageVisible;
      const pauseWhenTabHidden = useSettingsStore.getState().pauseWhenTabHidden;

      if (isPageVisible || pauseWhenTabHidden) {
        return;
      }

      // Advance the shared wall clock by the real elapsed time since the last
      // tick (the three.js `Clock` keeps its `elapsedTime` in step with wall
      // time) and drive the session's simulation clock directly.
      const clock = rootStore.getState().clock;
      const delta = clock.getDelta();
      session.clock.tick(delta, clock.elapsedTime, (step) => {
        session.tick(step);
      });
    });

    syncTicker();
    document.addEventListener("visibilitychange", syncTicker);
    const unsubscribeSettings = useSettingsStore.subscribe(syncTicker);

    return () => {
      document.removeEventListener("visibilitychange", syncTicker);
      unsubscribeSettings();
      worker.terminate();
    };
  }, [rootStore, session]);

  return null;
};
