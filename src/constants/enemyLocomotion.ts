import type { EnemyType } from "../core/types/game";

// The spec map decides which enemy type animates how; the renderer animates
// purely from the resolved trait, all on the pause-aware simulation clock.

// Biped enemies: alternating leg swings around the hip pivots.
export const WALK_AMPLITUDE = 0.55;
export const WALK_FREQUENCY = 9.5;

// Wraith (fast): hovers, bobbing vertically.
export const WRAITH_BOB_AMPLITUDE_RATIO = 0.12; // of the body radius
export const WRAITH_BOB_FREQUENCY = 7;

// Splitter: the colony breathes (±3% scale).
export const SPLITTER_BREATH_AMPLITUDE = 0.03;
export const SPLITTER_BREATH_FREQUENCY = 3.4;

// Splitter death: the colony lingers while the anticipation plays; children
// and burst spawn at the window's end, so they land together.
export const SPLITTER_DEATH_PREBURST_SECONDS = 0.28;

/**
 * `bobAmplitudeRatio` is relative to the body radius; a zero channel is off.
 */
export type EnemyLocomotionSpec = {
  bobAmplitudeRatio: number;
  bobFrequency: number;
  breathAmplitude: number;
  breathFrequency: number;
  walkAmplitude: number;
  walkFrequency: number;
  deathPreburstSeconds: number;
};

const NO_LOCOMOTION: EnemyLocomotionSpec = {
  bobAmplitudeRatio: 0,
  bobFrequency: 0,
  breathAmplitude: 0,
  breathFrequency: 0,
  walkAmplitude: 0,
  walkFrequency: 0,
  deathPreburstSeconds: 0,
};

const WALK: Partial<EnemyLocomotionSpec> = {
  walkAmplitude: WALK_AMPLITUDE,
  walkFrequency: WALK_FREQUENCY,
};

export const ENEMY_LOCOMOTION: Record<EnemyType, EnemyLocomotionSpec> = {
  basic: {
    ...NO_LOCOMOTION,
    ...WALK,
  },
  medic: {
    ...NO_LOCOMOTION,
    ...WALK,
  },
  tank: NO_LOCOMOTION,
  fast: {
    ...NO_LOCOMOTION,
    bobAmplitudeRatio: WRAITH_BOB_AMPLITUDE_RATIO,
    bobFrequency: WRAITH_BOB_FREQUENCY,
  },
  phantom: {
    ...NO_LOCOMOTION,
    bobAmplitudeRatio: WRAITH_BOB_AMPLITUDE_RATIO,
    bobFrequency: WRAITH_BOB_FREQUENCY,
  },
  splitter: {
    ...NO_LOCOMOTION,
    breathAmplitude: SPLITTER_BREATH_AMPLITUDE,
    breathFrequency: SPLITTER_BREATH_FREQUENCY,
    deathPreburstSeconds: SPLITTER_DEATH_PREBURST_SECONDS,
  },
  corrupter: {
    ...NO_LOCOMOTION,
    bobAmplitudeRatio: WRAITH_BOB_AMPLITUDE_RATIO,
    bobFrequency: WRAITH_BOB_FREQUENCY,
  },
};

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number): number => t * t * t;

const SQUASH_PHASE = 0.45;

/**
 * Squash-stretch anticipation: 0→0.45 squashes down and wide, 0.45→1 stretches
 * up and narrow.
 */
export const getDeathSquashScale = (
  progress: number
): { y: number; xz: number } => {
  const p = Math.min(1, Math.max(0, progress));
  if (p < SQUASH_PHASE) {
    const t = easeOutCubic(p / SQUASH_PHASE);
    return { y: 1 - 0.38 * t, xz: 1 + 0.22 * t };
  }
  const t = easeInCubic((p - SQUASH_PHASE) / (1 - SQUASH_PHASE));
  return { y: 0.62 + 0.78 * t, xz: 1.22 - 0.5 * t };
};

// Deterministic per-enemy phase so a wave never bobs in sync.
export const getLocomotionPhase = (seed: number): number =>
  (seed * 2.399963) % (Math.PI * 2);
