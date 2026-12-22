import { useCallback, useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";

import { useReducedMotion } from "./useReducedMotion";
import { createPauseClockEngine } from "../clock";

export type GetSimulationTime = (rawNow: number) => number;
export type GetTimeScale = () => number;

/**
 * The scene's pause-aware simulation clock: the pure-TS engine driven by the
 * R3F frame loop, shared through `useSimulationClock`. The pause opens from
 * the store flag, not a frame (the browser suspends rAF when hidden).
 */
export const usePauseClock = (
  shouldStopMovement: boolean
): [GetSimulationTime, GetTimeScale] => {
  const [engine] = useState(() => createPauseClockEngine());
  const reducedMotion = useReducedMotion();

  // Managed in an effect so StrictMode's double-invoke never leaks subscriptions.
  useEffect(() => {
    engine.subscribe();
    return () => engine.dispose();
  }, [engine]);

  useEffect(() => {
    engine.setReducedMotion(reducedMotion);
  }, [engine, reducedMotion]);

  void shouldStopMovement;

  useFrame((state, delta) => {
    engine.beginFrame(delta, state.clock.elapsedTime);
  }, -2);

  const getSimulationTime = useCallback<GetSimulationTime>(
    (rawNow: number) => engine.getEffectiveTime(rawNow),
    [engine]
  );
  const getTimeScale = useCallback<GetTimeScale>(
    () => engine.timeScale(),
    [engine]
  );

  return [getSimulationTime, getTimeScale];
};
