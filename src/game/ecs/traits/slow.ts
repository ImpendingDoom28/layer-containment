import { trait, type TraitRecord } from "koota";

/**
 * Pending slow request; same-frame requests merge (last hit wins strength,
 * expiry is latest). `expiresAt` is a pause-adjusted sim timestamp.
 */
export const slowRequest = trait({
  multiplier: 1,
  expiresAt: 0,
});

/**
 * Active slow; kept in its own trait so application and expiry are handled
 * entirely by the slow systems. `until` is a pause-adjusted sim timestamp.
 */
export const EnemySlow = trait({
  multiplier: 1,
  until: 0,
});

export type EnemySlowData = TraitRecord<typeof EnemySlow>;
