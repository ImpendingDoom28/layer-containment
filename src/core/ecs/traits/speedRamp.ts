import { trait } from "koota";

import type { SpeedRampConfig } from "../../types/game";

/**
 * How many path tiles one ramp step covers (a tile is the level's `tileSize`
 * world units). The threshold the system tracks is `tilesPerStep * tileSize`
 * of distance, so the mechanic reads the same on any level grid.
 */
export const DEFAULT_SPEED_RAMP_TILES_PER_STEP = 5;

/**
 * The speed multiplier of the first ramp step.
 */
export const DEFAULT_SPEED_RAMP_MULTIPLIER = 1.5;

/**
 * The per-step compounding factor applied to the ramp multiplier (step N is
 * `baseMultiplier * multiplierGrowth^N`, clamped by `maxMultiplier`), so the
 * enemy accelerates the more of its own path it covers.
 */
export const DEFAULT_SPEED_RAMP_MULTIPLIER_GROWTH = 1.15;

/** The ramp multiplier an enemy never exceeds. */
export const DEFAULT_SPEED_RAMP_MAX_MULTIPLIER = 2.5;

export type SpeedRampData = {
  /** The rule set the system reads (spawn-time data, never mutated). */
  config: SpeedRampConfig;
  /**
   * Completed ramp steps so far (the current tier index) — the only mutable
   * field, and it changes only when a step fires (never per frame), so
   * `useTrait(SpeedRamp)` is safe in the view (the HUD boss bar re-renders
   * only on tier changes).
   */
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
 * A generic "accelerates as it goes" ability: every `tilesPerStep` tiles of
 * path distance an enemy covers permanently raises its speed to the current
 * tier's multiplier — the increase never decays and never ends, so the enemy
 * keeps moving with the new speed for the rest of the round.
 *
 * Not boss-specific — any enemy can carry it. The Sector 3 "Coil Runner"
 * boss uses it on the level's long spiral: it starts at base speed and
 * visibly speeds up with each section it covers, so a defense tuned to its
 * walk-in pace stops matching it mid-path.
 *
 * The tier only caps at `maxMultiplier` (the steps keep counting, so a long
 * path keeps accelerating the enemy until the cap — the "the more of the path
 * it covers, the faster it gets" design; the Coil Runner then keeps the
 * capped speed for the rest of the walk). The trait is removed only when the
 * enemy reaches the path end or dies (the same consumption pattern as the
 * phase and path-swap systems), so a re-spawned or split enemy never inherits
 * it.
 *
 * AoS (callback) like `PathSwap`: `config` is an object, and SoA traits hold
 * primitives only. The per-frame distance accumulation lives on the hot
 * `EnemyMotion` (`speedRampDistance`) instead, so it never triggers a
 * re-render of this cold trait's subscribers.
 */
export const SpeedRamp = trait(createDefaultSpeedRamp);

/**
 * The speed multiplier of the tier reached after `steps` completed steps
 * (1 = base speed, clamped by `maxMultiplier`): step 1 is `baseMultiplier`,
 * each later step compounds by `multiplierGrowth` (step N:
 * `base * growth^(N-1)`). `steps` below 1 (no step fired yet) is base speed.
 * Exported for the HUD (the boss bar shows the boss's current ramp tier) and
 * tests.
 */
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
