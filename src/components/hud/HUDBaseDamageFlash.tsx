import { FC, useEffect, useRef } from "react";

import { useBaseHealth } from "../../core/hooks/useBaseHealth";
import { useGameStore } from "../../core/stores/useGameStore";

// Red vignette spiking and decaying on base damage; driven by rAF mutations on
// a persistent element (no React state per hit).
const FLASH_MAX_OPACITY = 0.38;
const FLASH_DECAY_LAMBDA = 4;

/**
 * Red damage flash on base-health drops; self-gates on `gameStatus ===
 * "playing"` and on health actually dropping, and skips reduced motion.
 */
export const HUDBaseDamageFlash: FC = () => {
  const gameStatus = useGameStore((state) => state.gameStatus);
  const baseHealth = useBaseHealth();
  const elementRef = useRef<HTMLDivElement | null>(null);
  const flashLevelRef = useRef(0);
  const rafRef = useRef(0);
  const lastHealthRef = useRef(0);

  useEffect(() => {
    if (baseHealth < lastHealthRef.current && gameStatus === "playing") {
      // A drop spikes the flash (per-tick acknowledgment, not damage-scaled).
      lastHealthRef.current = baseHealth;
      if (
        window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ===
        true
      ) {
        return;
      }
      flashLevelRef.current = 1;
      const element = elementRef.current;
      if (element) {
        element.style.opacity = String(FLASH_MAX_OPACITY);
      }
      if (!rafRef.current) {
        let previous = performance.now();
        const tick = (now: number) => {
          const delta = Math.min((now - previous) / 1000, 0.25);
          previous = now;
          const level = flashLevelRef.current;
          if (level <= 0.002) {
            flashLevelRef.current = 0;
            if (elementRef.current) {
              elementRef.current.style.opacity = "0";
            }
            rafRef.current = 0;
            return;
          }
          const reduced =
            window.matchMedia?.("(prefers-reduced-motion: reduce)")
              ?.matches === true;
          const next = reduced
            ? 0
            : level * Math.exp(-FLASH_DECAY_LAMBDA * delta);
          flashLevelRef.current = next;
          if (elementRef.current) {
            elementRef.current.style.opacity = String(next * FLASH_MAX_OPACITY);
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } else {
      // No drop: re-baseline without flashing.
      lastHealthRef.current = baseHealth;
    }
  }, [baseHealth, gameStatus]);

  useEffect(
    () => () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    },
    []
  );

  return (
    <div
      ref={elementRef}
      data-testid="base-damage-flash"
      className="base-damage-flash pointer-events-none absolute inset-0"
      style={{ opacity: 0 }}
    />
  );
};

HUDBaseDamageFlash.displayName = "HUDBaseDamageFlash";
