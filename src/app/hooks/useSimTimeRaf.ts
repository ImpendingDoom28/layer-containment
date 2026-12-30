import { useEffect, useState } from "react";

import { getSimTime } from "../../render/contexts/simTimeBridge";

/**
 * The session's simulation time for DOM consumers, polled on rAF from the
 * `simTimeBridge`; `enabled` gates the poll. Rounding to tenths of a second
 * caps re-renders at 10 Hz; the value freezes on pause with the game.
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
