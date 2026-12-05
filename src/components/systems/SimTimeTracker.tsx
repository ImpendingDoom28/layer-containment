import { useFrame } from "@react-three/fiber";
import type { FC } from "react";

import { setLastSimTime } from "../../core/contexts/simTimeBridge";
import { useSimulationClock } from "../../core/contexts/SimulationClockContext";

/**
 * Pushes the scene's pause-aware simulation time into the `simTimeBridge`
 * singleton once per rendered frame, for DOM consumers outside the Canvas
 * (the boss bar's phase countdown polls it via `useSimTimeRaf`).
 *
 * Must be mounted inside a live `SimulationClockProvider` — its `useFrame`
 * reads the provider's clock, so it renders nothing itself.
 */
export const SimTimeTracker: FC = () => {
  const { getSimulationTime } = useSimulationClock();

  useFrame((state) => {
    setLastSimTime(getSimulationTime(state.clock.elapsedTime));
  });

  return null;
};
