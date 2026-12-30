import type { World } from "koota";

import { SIM_SPEED } from "../flags/simSpeed";
import { createPauseClockEngine } from "../clock";
import { clampFrameDelta, MAX_FRAME_DELTA } from "../../utils/gameDelta";
import { useSettingsStore } from "../stores/useSettingsStore";
import type { SimulationFrame } from "./types";

/**
 * The session's simulation clock: pause/slow-mo/dilation engine plus e2e
 * fast-forward sub-ticking. The simulation owns its time, never scheduled by
 * React's frame loop.
 */
export type SimClock = {
  /** Current simulation time (seconds), frozen while stopped. */
  now: () => number;
  /** Pause-aware scene time, never accelerated by the test runner. */
  viewTime: (rawNow: number) => number;
  /** Current dilation (1 running, easing to 0 while stopped, `SLOW_MO_RATE` during a beat). */
  timeScale: () => number;
  /** True while the world is stopped (pause, game over, tab hidden). */
  isStopped: () => boolean;
  /**
   * Advance by `delta` wall-seconds at raw clock time `rawNow`; runs `onStep`
   * for each simulation step (sub-steps capped at `MAX_FRAME_DELTA` under
   * fast-forward).
   */
  tick: (
    delta: number,
    rawNow: number,
    onStep: (step: SimulationFrame) => void
  ) => void;
  /** Drop the store subscriptions. */
  dispose: () => void;
};

export const createSimClock = (options?: { frozen?: boolean; world?: World }): SimClock => {
  if (options?.frozen) {
    return {
      now: () => 0,
      viewTime: () => 0,
      timeScale: () => 0,
      isStopped: () => true,
      tick: (_delta, _rawNow, onStep) =>
        onStep({
          deltaSeconds: 0,
          simulationTimeSeconds: 0,
          canResolveGameplay: false,
        }),
      dispose: () => undefined,
    };
  }

  const engine = createPauseClockEngine(options?.world);
  // Fast-forward accumulator; unused at SIM_SPEED 1.
  let simTime = 0;
  // Raw clock time at the last tick; the domain pause/slow-mo segments anchor in.
  let lastRawNow = 0;

  // Subscriptions start on first tick (not construction): a StrictMode
  // construction-time subscription would leak.
  let started = false;
  let unsubscribeMotion: (() => void) | null = null;

  // Reduced motion: dilation snaps instead of easing.
  const applyReducedMotion = (): void => {
    engine.setReducedMotion(
      typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ===
          true
    );
  };

  const start = (): void => {
    if (started) return;
    started = true;
    engine.subscribe();
    applyReducedMotion();
    if (typeof window !== "undefined" && window.matchMedia) {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      const onChange = () => applyReducedMotion();
      query.addEventListener("change", onChange);
      unsubscribeMotion = () => query.removeEventListener("change", onChange);
    }
  };

  const stop = (): void => {
    if (!started) return;
    started = false;
    unsubscribeMotion?.();
    unsubscribeMotion = null;
    engine.dispose();
  };

  const tick = (
    delta: number,
    rawNow: number,
    onStep: (step: SimulationFrame) => void
  ): void => {
    start();
    lastRawNow = rawNow;
    // View clock time before dilation — the anchor for pause/slow-mo segments.
    const viewTime = engine.getEffectiveTime(rawNow);
    engine.beginFrame(delta, rawNow);

    const canResolveGameplay = !engine.isStopped();
    const pauseWhenTabHidden = useSettingsStore.getState().pauseWhenTabHidden;
    // Clamped for a hidden-tab resume (a hidden gap must not lunge motion
    // forward), dilated to 0 while stopped.
    const frameDelta =
      clampFrameDelta(delta, pauseWhenTabHidden) * engine.timeScale();

    if (SIM_SPEED <= 1) {
      // Production: single tick on the scene's raw clock.
      onStep({
        deltaSeconds: frameDelta,
        simulationTimeSeconds: viewTime,
        canResolveGameplay,
      });
      return;
    }

    // Fast-forward (e2e only): sub-steps capped at MAX_FRAME_DELTA keep the
    // integration stable.
    const targetAdvance = frameDelta * SIM_SPEED; // world-seconds this frame
    const subTicks = Math.max(1, Math.ceil(targetAdvance / MAX_FRAME_DELTA));
    const per = targetAdvance / subTicks;
    for (let i = 0; i < subTicks; i += 1) {
      simTime += per;
      onStep({
        deltaSeconds: per,
        simulationTimeSeconds: simTime,
        viewTimeSeconds: viewTime,
        canResolveGameplay,
      });
    }
  };

  return {
    // Under fast-forward this is the accelerated accumulator, so a DOM reader
    // (the boss bar's countdown) matches the simulated time.
    now: () => (SIM_SPEED > 1 ? simTime : engine.getEffectiveTime(lastRawNow)),
    viewTime: engine.getEffectiveTime,
    timeScale: engine.timeScale,
    isStopped: () => engine.isStopped(),
    tick,
    dispose: stop,
  };
};
