import { trait } from "koota";

import type { SpeedBurstConfig } from "../../types/game";

/**
 * How long (simulation seconds) a burst window of `SpeedBurst` runs at the
 * burst speed. Kept with the trait so the view can size its visuals (the
 * ring burst plays for the same duration).
 */
export const SPEED_BURST_WINDOW_SECONDS = 0.8;

/**
 * How many path tiles one burst step covers (a tile is the level's `tileSize`
 * world units). The threshold the system tracks is `tilesPerStep * tileSize`
 * of distance, so the mechanic reads the same on any level grid.
 */
export const DEFAULT_SPEED_BURST_TILES_PER_STEP = 5;

/**
 * The base speed multiplier of the first burst step.
 */
export const DEFAULT_SPEED_BURST_MULTIPLIER = 1.5;

/**
 * The per-step compounding factor applied to the burst multiplier (step N is
 * `baseMultiplier * multiplierGrowth^N`, clamped by `maxMultiplier`), so
 * every step the enemy covers more of its own path than the last.
 */
export const DEFAULT_SPEED_BURST_MULTIPLIER_GROWTH = 1.15;

/** The burst multiplier an enemy never exceeds. */
export const DEFAULT_SPEED_BURST_MAX_MULTIPLIER = 2.5;

export type SpeedBurstData = {
  /** The rule set the system reads (spawn-time data, never mutated). */
  config: SpeedBurstConfig;
  /**
   * Completed burst steps so far (the current tier index). The trait changes
   * only when a step fires — not per frame — so `useTrait(SpeedBurst)` is safe
   * in the view (the HUD boss bar re-renders only on tier changes and the
   * burst window's start).
   */
  steps: number;
  /**
   * The simulation timestamp the current burst window ends at (`0` = no
   * window in flight). The movement system multiplies the enemy's speed by
   * the current tier's multiplier while this is ahead of the simulation
   * time, and the view plays the ring burst over the same window.
   */
  burstUntil: number;
};

const createDefaultSpeedBurst = (): SpeedBurstData => ({
  config: {
    tilesPerStep: DEFAULT_SPEED_BURST_TILES_PER_STEP,
    baseMultiplier: DEFAULT_SPEED_BURST_MULTIPLIER,
    multiplierGrowth: DEFAULT_SPEED_BURST_MULTIPLIER_GROWTH,
    maxMultiplier: DEFAULT_SPEED_BURST_MAX_MULTIPLIER,
  },
  steps: 0,
  burstUntil: 0,
});

/**
 * A generic "accelerates as it goes" ability: an enemy carrying this trait
 * runs a burst window (the movement system applies the current tier's speed
 * multiplier on it) every `tilesPerStep` tiles of path distance it covers.
 *
 * Not boss-specific — any enemy can carry it. The Sector 3 "Coil Runner"
 * boss uses it on the level's long spiral: it starts at base speed and
 * visibly speeds up with each section it covers, so a defense tuned to its
 * walk-in pace stops matching it mid-path.
 *
 * The tier only caps at `maxMultiplier` (the steps keep counting, so a long
 * path keeps accelerating the enemy until the cap — the "the more of the path
 * it covers, the faster it gets" design). The trait is removed only when the
 * enemy reaches the path end or dies (the same consumption pattern as the
 * phase and path-swap systems), so a re-spawned or split enemy never
 * inherits it.
 *
 * AoS (callback) like `PathSwap`: `config` is an object, and SoA traits hold
 * primitives only. The per-frame distance accumulation lives on the hot
 * `EnemyMotion` (`speedBurstDistance`) instead, so it never triggers a
 * re-render of this cold trait's subscribers.
 */
export const SpeedBurst = trait(createDefaultSpeedBurst);

/**
 * The speed multiplier of the burst window that fires after `steps` completed
 * steps (1 = base speed, clamped by `maxMultiplier`): step 1 is
 * `baseMultiplier`, each later step compounds by `multiplierGrowth` (step N:
 * `base * growth^(N-1)`). `steps` below 1 (no step fired yet) is base speed.
 * Exported for the HUD (the boss bar shows the boss's current burst tier) and
 * tests.
 */
export const getSpeedBurstMultiplier = (
  config: SpeedBurstConfig,
  steps: number
): number =>
  steps < 1
    ? 1
    : Math.min(
        config.maxMultiplier,
        config.baseMultiplier * Math.pow(config.multiplierGrowth, steps - 1)
      );
