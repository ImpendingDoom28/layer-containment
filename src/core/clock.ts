import { SLOW_MO_BEAT_SECONDS, SLOW_MO_RATE } from "../constants/slowMo";
import { getShouldStopMovement } from "./getShouldStopMovement";
import {
  beginPauseSegment,
  beginSlowMoSegment,
  createPauseClock,
  endPauseSegment,
  endSlowMoSegment,
  getEffectiveGameTime,
  type PauseClock,
} from "../utils/pauseClock";
import { useGameStore } from "./stores/useGameStore";
import { useSettingsStore } from "./stores/useSettingsStore";
import { useWaveStore } from "./stores/useWaveStore";

/**
 * The pause-aware simulation clock engine in pure TypeScript (no React, no
 * three.js): a raw clock time (wall-driven, never stopped), an effective
 * game time that freezes the instant movement stops (slow expiry, regen,
 * heal-pulse scheduling, tower-fire timing), and a time scale that eases
 * 1 → 0 over `DILATION_DURATION` seconds when movement stops and back to 1 on
 * resume (snapping under `prefers-reduced-motion`), so visible motion slows
 * into stillness instead of cutting.
 *
 * The engine is driven imperatively by `beginFrame(delta, rawNow)` — once per
 * frame (the scene's view clock, from the R3F loop) or per worker tick (the
 * session's simulation clock). `rawNow` is the caller's raw clock source (the
 * three.js `elapsedTime`); the engine uses it only as the anchor for
 * pause/slow-mo segments and reads the effective time at it via
 * `getEffectiveTime`. It never accumulates its own clock, so the same engine
 * serves both the view (which passes the three.js elapsed) and the session
 * (which passes the same view raw clock) with identical pause/slow-mo/dilation
 * math.
 *
 * The pause segment is opened by a store subscription, not a frame, because
 * the browser suspends requestAnimationFrame while the tab is hidden — a
 * frame-driven transition could never observe a pause that starts there (wave
 * spawning would then burst the whole queue on resume). The segment opens at
 * the current raw clock time and is closed at the next frame's raw clock time,
 * which already spans the hidden gap, so the gap folds into one pause segment
 * and is excluded from effective simulation time. `subscribe()`/`dispose()`
 * manage that subscription explicitly (idempotent) so callers can start and
 * stop it on their own lifecycle — important under React StrictMode, whose
 * double-invoke must not leak a second set of subscriptions.
 *
 * The last-enemy slow-mo beat reuses the same machinery: when the wave store
 * bumps `waveClearedPulse` (the field just cleared) while the world is running,
 * the engine marks a beat pending and the next running frame opens a slow-mo
 * segment — the world eases down to `SLOW_MO_RATE` for `SLOW_MO_BEAT_SECONDS`
 * of wall time and back, and effective game time advances at that rate for the
 * segment. A real pause owns the clock from the instant it starts: an open
 * beat is folded up and a pending one is dropped, so no beat time is counted
 * while the world is stopped.
 */
export type PauseClockEngine = {
  /** Effective simulation time at the given raw clock instant. */
  getEffectiveTime: (rawNow: number) => number;
  /** Current dilation (1 running, easing to 0 while stopped, `SLOW_MO_RATE` during a beat). */
  timeScale: () => number;
  /** True while the world is stopped (pause, game over, tab hidden). */
  isStopped: () => boolean;
  /**
   * One frame/tick: perform the pause/slow-mo segment bookkeeping anchored at
   * `rawNow` and ease the dilation by the raw wall `delta`.
   */
  beginFrame: (delta: number, rawNow: number) => void;
  /** Snap the dilation (and all easing) instead of easing — reduced motion. */
  setReducedMotion: (reduced: boolean) => void;
  /** Start reacting to the game stores (pause/resume, slow-mo beats). Idempotent. */
  subscribe: () => void;
  /** Stop reacting to the game stores. Idempotent. */
  dispose: () => void;
};

const DILATION_DURATION = 0.2;

const smoothstep = (t: number) => t * t * (3 - 2 * t);

export const createPauseClockEngine = (): PauseClockEngine => {
  const pauseClock: PauseClock = createPauseClock();
  let hasRunFrame = false;
  let pendingResume = false;
  let timeScale = 1;
  let targetScale = 1;
  let transitionFrom = 1;
  let transitionElapsed = DILATION_DURATION;
  let reducedMotion = false;
  // Last observed wave-cleared pulse: a bump while the world is running
  // requests the slow-mo beat.
  let lastClearedPulse = useWaveStore.getState().waveClearedPulse;
  let pendingSlowMo = false;
  // Raw-clock end of the current slow-mo beat, or null while it is not open.
  let slowMoEnd: number | null = null;
  // The raw clock time at which the most recent store change (pause/resume)
  // happened: the anchor the pause segment opens at and a folded-up beat ends
  // at. Updated every frame so a pause that opens between frames is anchored
  // at the last frame's clock time (the same rule the frame-driven version
  // used).
  let rawNowAtStop = 0;
  let subscribed = false;

  const isStopped = (): boolean => {
    const { gameStatus, isPageVisible } = useGameStore.getState();
    const { pauseWhenTabHidden } = useSettingsStore.getState();
    return getShouldStopMovement(
      gameStatus,
      gameStatus === "gameOver" ||
        gameStatus === "won" ||
        gameStatus === "gameMenu",
      isPageVisible,
      pauseWhenTabHidden
    );
  };

  // The pause opens on the store flag changing, not on a frame: the browser
  // suspends requestAnimationFrame while the tab is hidden, so a frame-driven
  // transition can never observe a pause that starts there.
  const onStateChange = () => {
    const stopped = isStopped();
    if (stopped) {
      pendingResume = false;
      pendingSlowMo = false;
      if (pauseClock.slowMoSegmentStart !== null) {
        endSlowMoSegment(pauseClock, rawNowAtStop, SLOW_MO_RATE);
        slowMoEnd = null;
      }
      if (hasRunFrame && pauseClock.pauseSegmentStart === null) {
        beginPauseSegment(pauseClock, rawNowAtStop);
      }
    } else if (pauseClock.pauseSegmentStart !== null) {
      pendingResume = true;
    }
  };

  const onWaveCleared = (state: { waveClearedPulse: number }) => {
    if (state.waveClearedPulse === lastClearedPulse) return;
    lastClearedPulse = state.waveClearedPulse;
    if (!isStopped()) pendingSlowMo = true;
  };

  let unsubscribeState: (() => void) | null = null;
  let unsubscribeSettings: (() => void) | null = null;
  let unsubscribeWave: (() => void) | null = null;

  const beginFrame = (delta: number, rawNow: number) => {
    hasRunFrame = true;
    rawNowAtStop = rawNow;

    if (pendingResume) {
      endPauseSegment(pauseClock, rawNow);
      pendingResume = false;
    }

    // Open a beat requested while the world is running, on this frame.
    if (pendingSlowMo && !isStopped() && pauseClock.slowMoSegmentStart === null) {
      beginSlowMoSegment(pauseClock, rawNow, SLOW_MO_RATE);
      slowMoEnd = rawNow + SLOW_MO_BEAT_SECONDS;
      pendingSlowMo = false;
    }

    // Close the beat once its wall-time budget is spent.
    if (slowMoEnd !== null && rawNow >= slowMoEnd) {
      endSlowMoSegment(pauseClock, rawNow, SLOW_MO_RATE);
      slowMoEnd = null;
    }

    const target = isStopped() ? 0 : slowMoEnd !== null ? SLOW_MO_RATE : 1;
    if (target !== targetScale) {
      targetScale = target;
      transitionFrom = timeScale;
      transitionElapsed = 0;
    }
    if (timeScale !== targetScale) {
      if (reducedMotion) {
        timeScale = targetScale;
      } else {
        transitionElapsed = Math.min(
          DILATION_DURATION,
          transitionElapsed + delta
        );
        const t = transitionElapsed / DILATION_DURATION;
        timeScale =
          t >= 1
            ? targetScale
            : transitionFrom + (targetScale - transitionFrom) * smoothstep(t);
      }
    }
  };

  return {
    getEffectiveTime: (rawNow: number) =>
      getEffectiveGameTime(rawNow, pauseClock),
    timeScale: () => timeScale,
    isStopped,
    beginFrame,
    setReducedMotion: (reduced: boolean) => {
      reducedMotion = reduced;
    },
    subscribe: () => {
      if (subscribed) return;
      subscribed = true;
      unsubscribeState = useGameStore.subscribe(onStateChange);
      unsubscribeSettings = useSettingsStore.subscribe(onStateChange);
      unsubscribeWave = useWaveStore.subscribe(onWaveCleared);
    },
    dispose: () => {
      if (!subscribed) return;
      subscribed = false;
      unsubscribeState?.();
      unsubscribeSettings?.();
      unsubscribeWave?.();
      unsubscribeState = unsubscribeSettings = unsubscribeWave = null;
    },
  };
};
