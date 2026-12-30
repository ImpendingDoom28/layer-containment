import { useEffect, useRef, useState } from "react";

/**
 * Tween duration in ms; short enough to feel instant, long enough that a big
 * swing visibly rolls up.
 */
export const MONEY_TWEEN_DURATION_MS = 250;

const prefersReducedMotion = (): boolean =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;

/**
 * Eases the money counter toward `target` (ease-out, ~250ms). Retargets from
 * the on-screen value when interrupted; tiny deltas and reduced motion snap.
 */
export const useMoneyCounter = (target: number): number => {
  const [displayed, setDisplayed] = useState(target);
  const displayedRef = useRef(target);
  const rafRef = useRef(0);

  useEffect(() => {
    const from = displayedRef.current;
    const to = target;
    if (from === to) return;

    if (prefersReducedMotion()) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      displayedRef.current = to;
      setDisplayed(to);
      return;
    }

    // Fast path: a delta this small renders in one frame's step anyway.
    if (Math.abs(to - from) < 4) {
      displayedRef.current = to;
      setDisplayed(to);
      return;
    }

    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min((now - start) / MONEY_TWEEN_DURATION_MS, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + (to - from) * eased);
      displayedRef.current = value;
      setDisplayed(value);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = 0;
        displayedRef.current = to;
        setDisplayed(to);
      }
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  return displayed;
};
