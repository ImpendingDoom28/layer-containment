import { world as appWorld } from "../game/ecs/world";
import { getRunStatus, subscribeRunStatus } from "../game/ecs/selectors/runStatus";
import { SLOW_MO_BEAT_SECONDS, SLOW_MO_RATE } from "../game/constants/slowMo";
import { getShouldStopMovement } from "./getShouldStopMovement";
import {
  beginPauseSegment,
  beginSlowMoSegment,
  createPauseClock,
  endPauseSegment,
  endSlowMoSegment,
  getEffectiveGameTime,
  type PauseClock,
} from "./pauseClock";
import { useGameStore } from "./stores/useGameStore";
import { useSettingsStore } from "./stores/useSettingsStore";
import { gameEvents } from "../shared/eventEmitter";
import { GameEvent } from "../game/types/enums/events";

/**
 * Pause-aware simulation clock engine (no React, no three.js): an effective
 * game time that freezes when movement stops, with a time scale easing
 * 1 → 0 over `DILATION_DURATION` seconds (snapping under reduced motion).
 * Driven imperatively by `beginFrame(delta, rawNow)` — the engine never
 * accumulates its own clock; the caller's raw clock (`rawNow`) anchors the
 * pause/slow-mo segments, so the same math serves the view and the session.
 *
 * The pause segment is opened by a store subscription, not a frame: the
 * browser suspends rAF while the tab is hidden, so a frame-driven transition
 * could never observe a pause starting there (wave spawning would then burst
 * on resume). `subscribe()`/`dispose()` are idempotent for React StrictMode.
 * The last-enemy slow-mo beat reuses the same machinery: `WAVE_CLEARED` while
 * the world is running opens a slow-mo segment for `SLOW_MO_BEAT_SECONDS` of
 * wall time; a real pause folds up an open beat and drops a pending one.
 */
export type PauseClockEngine = {
  getEffectiveTime: (rawNow: number) => number;
  /** Current dilation (1 running, easing to 0 while stopped). */
  timeScale: () => number;
  isStopped: () => boolean;
  /**
   * One frame/tick: segment bookkeeping anchored at `rawNow`, easing the
   * dilation by the raw wall `delta`.
   */
  beginFrame: (delta: number, rawNow: number) => void;
  setReducedMotion: (reduced: boolean) => void;
  subscribe: () => void;
  dispose: () => void;
};

const DILATION_DURATION = 0.2;

const smoothstep = (t: number) => t * t * (3 - 2 * t);

export const createPauseClockEngine = (world = appWorld): PauseClockEngine => {
  const pauseClock: PauseClock = createPauseClock();
  let hasRunFrame = false;
  let pendingResume = false;
  let timeScale = 1;
  let targetScale = 1;
  let transitionFrom = 1;
  let transitionElapsed = DILATION_DURATION;
  let reducedMotion = false;
  // `WAVE_CLEARED` (drained onto the bus by the event sink) while running
  // requests a slow-mo beat.
  let pendingSlowMo = false;
  let slowMoEnd: number | null = null;
  // Raw clock time of the most recent store change: the anchor the pause
  // segment opens at. Updated every frame.
  let rawNowAtStop = 0;
  let subscribed = false;

  const isStopped = (): boolean => {
    const gameStatus = getRunStatus(world);
    const { isPageVisible } = useGameStore.getState();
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

  // The pause opens on the store flag changing, not on a frame (rAF is
  // suspended while the tab is hidden).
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

  const onWaveCleared = () => {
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

    // Open a requested beat on this frame.
    if (
      pendingSlowMo &&
      !isStopped() &&
      pauseClock.slowMoSegmentStart === null
    ) {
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
      const offVisibility = useGameStore.subscribe(onStateChange);
      const offStatus = subscribeRunStatus(world, onStateChange);
      unsubscribeState = () => {
        offVisibility();
        offStatus();
      };
      unsubscribeSettings = useSettingsStore.subscribe(onStateChange);
      unsubscribeWave = gameEvents.on(GameEvent.WAVE_CLEARED, onWaveCleared);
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
