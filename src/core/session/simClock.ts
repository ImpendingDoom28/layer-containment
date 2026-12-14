import { SIM_SPEED } from "../flags/simSpeed";
import { createPauseClockEngine } from "../clock";
import { clampFrameDelta, MAX_FRAME_DELTA } from "../../utils/gameDelta";
import { useGameStore } from "../stores/useGameStore";
import { useSettingsStore } from "../stores/useSettingsStore";
import type { SimulationFrame } from "./types";

/**
 * The session's own simulation clock (pure TypeScript, no React, no three.js):
 * the pause/slow-mo/dilation engine (see `createPauseClockEngine`) plus the
 * e2e fast-forward sub-ticking, so the simulation owns its time and is never
 * scheduled by React's frame loop.
 *
 * `tick(delta, rawNow, onStep)` advances the clock by `delta` wall-seconds at
 * the scene's raw clock time `rawNow` (the three.js `elapsedTime` — the same
 * clock the scene's FX run on, so the simulation's timers and the view's
 * reveal gate stay in one time domain) and produces the simulation step(s):
 *
 *  - **Production** (`SIM_SPEED` 1): one step whose `deltaSeconds` is the
 *    frame's dilated delta (the motion ease) and whose
 *    `simulationTimeSeconds` is the pause-aware effective time — exactly the
 *    original single real-time tick, on the scene's raw clock (so it
 *    coincides with the view's effective time).
 *  - **Fast-forward** (`SIM_SPEED` > 1, e2e only): the frame is split into
 *    sub-steps capped at `MAX_FRAME_DELTA` (so no single step is large enough
 *    for an enemy to skip a path corner or a projectile to tunnel through a
 *    target), and the session's simulation time runs `SIM_SPEED`× per wall
 *    second on its own accumulator — decoupled from the scene's view clock,
 *    which keeps running at wall time for the FX (carried as
 *    `viewTimeSeconds` so the wave-1 reveal gate compares against it).
 *
 * The session owns exactly one of these. `GameSessionSystem` drives it from
 * the R3F frame loop; the background-tick worker drives it directly (50 ms
 * ticks) when the tab is hidden, so the simulation runs identically whether
 * the page is visible or not — and this is the clock a future headless worker
 * or server would drive.
 */
export type SimClock = {
  /**
   * The current simulation time (seconds) — the same time the steps carry as
   * `simulationTimeSeconds` (the production effective time, or the
   * fast-forward accumulator), frozen while the world is stopped.
   */
  now: () => number;
  /** Current dilation (1 running, easing to 0 while stopped, `SLOW_MO_RATE` during a beat). */
  timeScale: () => number;
  /** True while the world is stopped (pause, game over, tab hidden). */
  isStopped: () => boolean;
  /**
   * Advance the clock by `delta` wall-seconds at raw clock time `rawNow` and
   * run `onStep` for each simulation step (the frame, or its
   * `MAX_FRAME_DELTA`-capped sub-steps under the fast-forward). A step is a
   * `SimulationFrame`, handed straight to `session.tick`.
   */
  tick: (
    delta: number,
    rawNow: number,
    onStep: (step: SimulationFrame) => void
  ) => void;
  /** Drop the store subscriptions. */
  dispose: () => void;
};

export const createSimClock = (options?: { frozen?: boolean }): SimClock => {
  if (options?.frozen) {
    return {
      now: () => 0,
      timeScale: () => 0,
      isStopped: () => true,
      tick: (_delta, _rawNow, onStep) =>
        onStep({
          deltaSeconds: 0,
          simulationTimeSeconds: 0,
          canResolveGameplay: false,
          gameStatus: useGameStore.getState().gameStatus,
        }),
      dispose: () => undefined,
    };
  }

  const engine = createPauseClockEngine();
  // The session's accelerated simulation time: the fast-forward accumulator,
  // decoupled from the scene's view (wall) clock. Under the fast-forward this
  // is the current simulation time (`now()` reports it); unused at SIM_SPEED 1.
  let simTime = 0;
  // The scene's raw clock time (three.js elapsedTime) at the last tick: the
  // domain every pause/slow-mo segment is anchored in and the one `now()`
  // reads the production simulation time from.
  let lastRawNow = 0;

  // The engine's store subscriptions and the reduced-motion listener are
  // started on the first tick (not at construction) and dropped on
  // `dispose()`: a session is created (and briefly discarded) per mount, and
  // under React StrictMode a construction-time subscription would leak.
  let started = false;
  let unsubscribeMotion: (() => void) | null = null;

  // Mirror the view's reduced-motion behaviour: under `prefers-reduced-motion`
  // the dilation snaps instead of easing (the session is pure TS, so it reads
  // the media query directly rather than the `useReducedMotion` hook).
  const applyReducedMotion = (): void => {
    engine.setReducedMotion(
      typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true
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
    // The view clock time before this frame's dilation advances it — the
    // anchor the pause/slow-mo segments open/close at and the one the
    // production `simulationTimeSeconds` and the fast-forward `viewTime` are
    // both read from (matching the original, which read
    // `getSimulationTime(state.clock.elapsedTime)` on the same raw clock).
    const viewTime = engine.getEffectiveTime(rawNow);
    // Segment bookkeeping (pause/slow-mo) and the dilation are driven by the
    // raw frame delta and the raw clock time.
    engine.beginFrame(delta, rawNow);

    const canResolveGameplay = !engine.isStopped();
    const pauseWhenTabHidden = useSettingsStore.getState().pauseWhenTabHidden;
    // The world's per-frame delta: real delta, clamped for a hidden-tab resume
    // (a hidden gap must not lunge motion forward), dilated to 0 while the
    // world is stopped. This is the production step size the fast-forward
    // integrates.
    const frameDelta = clampFrameDelta(delta, pauseWhenTabHidden) * engine.timeScale();

    if (SIM_SPEED <= 1) {
      // Production: exactly the original single tick (real-time simulation),
      // on the scene's raw clock (so it coincides with the view's effective
      // time — the same value `getSimulationTime(elapsedTime)` returned).
      onStep({
        deltaSeconds: frameDelta,
        simulationTimeSeconds: viewTime,
        canResolveGameplay,
        gameStatus: useGameStore.getState().gameStatus,
      });
      return;
    }

    // Fast-forward (e2e only): advance the simulation SIM_SPEED× per wall
    // second on the session's own accumulator (decoupled from the view clock,
    // which keeps running at wall time for the FX). The frame is split into
    // sub-steps capped at MAX_FRAME_DELTA so the integration stays stable.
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
        gameStatus: useGameStore.getState().gameStatus,
      });
    }
  };

  return {
    // The current simulation time: in production the pause-aware effective
    // time on the scene's raw clock (where the last frame ran); under the
    // fast-forward the session's own accelerated accumulator (the steps'
    // `simulationTimeSeconds`), so a DOM reader (the boss bar's countdown)
    // matches the time the simulation actually advanced on.
    now: () =>
      SIM_SPEED > 1 ? simTime : engine.getEffectiveTime(lastRawNow),
    timeScale: () => engine.timeScale(),
    isStopped: () => engine.isStopped(),
    tick,
    dispose: stop,
  };
};
