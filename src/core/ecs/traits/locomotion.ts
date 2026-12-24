import { trait, type TraitRecord } from "koota";

/**
 * Cold per-enemy animation spec, resolved at spawn. `phase` is seeded by the
 * enemy id so a wave never animates in sync. A zero channel is off.
 */
export const EnemyLocomotion = trait({
  phase: 0,
  bobAmplitude: 0,
  bobFrequency: 0,
  breathAmplitude: 0,
  breathFrequency: 0,
  walkAmplitude: 0,
  walkFrequency: 0,
  deathPreburstSeconds: 0,
});

export type EnemyLocomotionData = TraitRecord<typeof EnemyLocomotion>;
