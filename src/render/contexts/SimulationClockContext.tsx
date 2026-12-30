import { useRunStatus } from "@/app/hooks/useRunStatus";
import { createContext, FC, ReactNode, useContext, useMemo } from "react";

import {
  usePauseClock,
  type GetSimulationTime,
  type GetTimeScale,
} from "../hooks/usePauseClock";
import type { SimClock } from "../../game/session/types";
import { getShouldStopMovement } from "../../app/getShouldStopMovement";
import {
  isPageVisibleSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import {
  pauseWhenTabHiddenSelector,
  useSettingsStore,
} from "../../app/stores/useSettingsStore";

export type SimulationClockValue = {
  /** Simulation time that freezes the moment movement stops. */
  getSimulationTime: GetSimulationTime;
  /** Eases 1 → 0 over ~200ms; scale per-frame deltas by it. */
  getTimeScale: GetTimeScale;
  /** True while the world is stopped. */
  shouldStopMovement: boolean;
};

const SimulationClockContext = createContext<SimulationClockValue | null>(null);

/** Must be used within a `SimulationClockProvider` (inside the `<Canvas>`). */
export const useSimulationClock = (): SimulationClockValue => {
  const value = useContext(SimulationClockContext);
  if (!value) {
    throw new Error(
      "useSimulationClock must be used within a SimulationClockProvider"
    );
  }
  return value;
};

/**
 * The callbacks are stable, so the value only changes identity when
 * `shouldStopMovement` toggles: consumers re-render on pause/resume, never per frame.
 */
type Props = { children: ReactNode; clock?: SimClock };
export const SimulationClockProvider: FC<Props> = ({ clock, children }) =>
  clock ? (
    <ClockValue
      getSimulationTime={clock.viewTime}
      getTimeScale={clock.timeScale}
    >
      {children}
    </ClockValue>
  ) : (
    <StandaloneClock>{children}</StandaloneClock>
  );

const StandaloneClock: FC<Props> = ({ children }) => {
  const [getSimulationTime, getTimeScale] = usePauseClock();
  return (
    <ClockValue
      getSimulationTime={getSimulationTime}
      getTimeScale={getTimeScale}
    >
      {children}
    </ClockValue>
  );
};

const ClockValue: FC<
  Props & Pick<SimulationClockValue, "getSimulationTime" | "getTimeScale">
> = ({ getSimulationTime, getTimeScale, children }) => {
  const gameStatus = useRunStatus();
  const isPageVisible = useGameStore(isPageVisibleSelector);
  const pauseWhenTabHidden = useSettingsStore(pauseWhenTabHiddenSelector);
  const shouldDisableControls =
    gameStatus === "gameOver" ||
    gameStatus === "won" ||
    gameStatus === "gameMenu";
  const shouldStopMovement = getShouldStopMovement(
    gameStatus,
    shouldDisableControls,
    isPageVisible,
    pauseWhenTabHidden
  );

  const value = useMemo(
    (): SimulationClockValue => ({
      getSimulationTime,
      getTimeScale,
      shouldStopMovement,
    }),
    [getSimulationTime, getTimeScale, shouldStopMovement]
  );

  return (
    <SimulationClockContext.Provider value={value}>
      {children}
    </SimulationClockContext.Provider>
  );
};
