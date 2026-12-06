import { useCallback, useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";

import { useReducedMotion } from "./useReducedMotion";
import { createPauseClockEngine } from "../clock";

export type GetSimulationTime = (rawNow: number) => number;
export type GetTimeScale = () => number;

/**
 * The scene's pause-aware simulation clock: the shared pure-TS engine
 * (`createPauseClockEngine`) driven by the R3F frame loop, shared with every
 * in-Canvas consumer (portals, floating text, enemy effects, movement, tower
 * fire, projectiles) through `useSimulationClock`.
 *
 * The engine owns the pause/slow-mo segment bookkeeping (the pause opens from
 * the store flag, not a frame, because the browser suspends
 * requestAnimationFrame while the tab is hidden) and the time-scale dilation;
 * this hook only refreshes them each frame from the three.js clock. The
 * callbacks are stable, so `SimulationClockProvider`'s context value only
 * changes identity when `shouldStopMovement` toggles: consumers re-render on
 * pause/resume (rare) and never per frame.
 */
export const usePauseClock = (
  shouldStopMovement: boolean
): [GetSimulationTime, GetTimeScale] => {
  const [engine] = useState(() => createPauseClockEngine());
  const reducedMotion = useReducedMotion();

  // The engine subscribes to the game stores to open the pause segment on a
  // store change (not a frame). Managed in an effect so React StrictMode's
  // double-invoke (create → dispose → create) never leaks a second set of
  // subscriptions.
  useEffect(() => {
    engine.subscribe();
    return () => engine.dispose();
  }, [engine]);

  useEffect(() => {
    engine.setReducedMotion(reducedMotion);
  }, [engine, reducedMotion]);

  // Driven from the view frame loop; the engine's store subscriptions handle
  // the hidden-tab pause (no frame runs there, so the pause opens on the
  // store flag and is closed at the first frame after resuming).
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
