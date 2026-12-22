import { trait } from "koota";

import type { SpeedRampConfig } from "../../types/game";

/** Path tiles one ramp step covers; the tracked threshold is `tilesPerStep * tileSize`. */
export const DEFAULT_SPEED_RAMP_TILES_PER_STEP = 5;

/** Speed multiplier of the first ramp step. */
export const DEFAULT_SPEED_RAMP_MULTIPLIER = 1.5;

/** Per-step compounding factor: step N = `base * growth^N`, clamped by `maxMultiplier`. */
export const DEFAULT_SPEED_RAMP_MULTIPLIER_GROWTH = 1.15;

/** The multiplier an enemy never exceeds. */
export const DEFAULT_SPEED_RAMP_MAX_MULTIPLIER = 2.5;

export type SpeedRampData = {
  /** Spawn-time rule set, never mutated. */
  config: SpeedRampConfig;
  /** Completed steps (the only mutable field); changes only when a step fires, so `useTrait(SpeedRamp)` is safe in the view. */
  steps: number;
};

const createDefaultSpeedRamp = (): SpeedRampData => ({
  config: {
    tilesPerStep: DEFAULT_SPEED_RAMP_TILES_PER_STEP,
    baseMultiplier: DEFAULT_SPEED_RAMP_MULTIPLIER,
    multiplierGrowth: DEFAULT_SPEED_RAMP_MULTIPLIER_GROWTH,
    maxMultiplier: DEFAULT_SPEED_RAMP_MAX_MULTIPLIER,
  },
  steps: 0,
});

/**
 * Generic "accelerates as it goes" ability: every `tilesPerStep` tiles covered
 * permanently raises speed (capped at `maxMultiplier`); never decays. AoS like
 * `PathSwap`; per-frame distance lives on the hot `EnemyMotion`.
 */
export const SpeedRamp = trait(createDefaultSpeedRamp);

/** Tier multiplier after `steps` steps (`base * growth^(N-1)`, clamped; steps < 1 = base speed). Exported for the HUD and tests. */
export const getSpeedRampMultiplier = (
  config: SpeedRampConfig,
  steps: number
): number =>
  steps < 1
    ? 1
    : Math.min(
        config.maxMultiplier,
        config.baseMultiplier * Math.pow(config.multiplierGrowth, steps - 1)
      );
