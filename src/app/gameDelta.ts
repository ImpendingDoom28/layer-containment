import { BACKGROUND_TICK_INTERVAL_MS } from "../game/constants/game";

/**
 * Upper bound (seconds) for a frame's delta while "pause when tab is hidden"
 * is on: capping to one ticker tick keeps movement consistent with the paused
 * clock. When the setting is off, large deltas are legitimate.
 */
export const MAX_FRAME_DELTA = 1 / (1000 / BACKGROUND_TICK_INTERVAL_MS);

export const clampFrameDelta = (
  delta: number,
  pauseWhenTabHidden: boolean
): number => (pauseWhenTabHidden ? Math.min(delta, MAX_FRAME_DELTA) : delta);
