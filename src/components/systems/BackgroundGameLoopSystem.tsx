import { useEffect, type FC } from "react";
import { useStore } from "@react-three/fiber";

import BackgroundTickerWorker from "../../core/workers/backgroundTicker.worker?worker";
import { useGameStore } from "../../core/stores/useGameStore";
import { useSettingsStore } from "../../core/stores/useSettingsStore";
import type { GameSessionController } from "../../core/session/types";

type BackgroundGameLoopSystemProps = {
  session: GameSessionController;
};

/** Keeps the game running while the page is hidden (when "pause when tab
 * hidden" is off): the worker's tick drives the session's simulation clock
 * directly; the R3F store is used only to reach the shared wall clock. */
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

      // Advance the shared wall clock, then drive the session's clock.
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
