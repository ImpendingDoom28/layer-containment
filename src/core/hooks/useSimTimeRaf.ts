import { useEffect, useState } from "react";

import { getSimTime } from "../contexts/simTimeBridge";

/**
 * The session's simulation time for DOM (non-Canvas) consumers, polled on
 * `requestAnimationFrame` from the `simTimeBridge` (which holds the session's
 * own simulation clock; see `simTimeBridge`). `enabled` gates the poll (a
 * consumer only wants the value while a phased boss is on the field); while
 * disabled it returns the last read value without running the loop.
 *
 * Rounding to tenths of a second keeps the re-render rate at 10 Hz at most
 * (a countdown's display granularity) instead of one per frame; the value
 * freezes on pause with the game, so a paused countdown holds its value.
 */
export const useSimTimeRaf = (enabled: boolean): number => {
  const [time, setTime] = useState(() => Math.round(getSimTime() * 10) / 10);

  useEffect(() => {
    if (!enabled) return;
    let rafId: number;
    let lastSeen: number | null = null;
    const poll = () => {
      const rounded = Math.round(getSimTime() * 10) / 10;
      if (lastSeen === null || rounded !== lastSeen) {
        lastSeen = rounded;
        setTime(rounded);
      }
      rafId = requestAnimationFrame(poll);
    };
    rafId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(rafId);
  }, [enabled]);

  return time;
};
