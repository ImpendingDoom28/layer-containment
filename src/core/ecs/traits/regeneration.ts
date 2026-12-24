import { trait, type TraitRecord } from "koota";

/**
 * The heal rate (`EnemyState.regenFlat`, HP/sec) stays on the cold `EnemyState`.
 *
 * `lastRegenTick` is the pause-adjusted timestamp of the last tick; `-1` means "no
 * baseline yet" (a `0` would credit a mid-game spawn with healing for all time before
 * it spawned). It must advance every tick even at full health: freezing the baseline
 * would heal all the idle time in one burst on the next injury.
 */
export const EnemyRegeneration = trait({
  lastRegenTick: -1,
});

export type EnemyRegenerationData = TraitRecord<typeof EnemyRegeneration>;
