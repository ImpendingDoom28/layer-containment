import { trait, type TraitRecord } from "koota";

/**
 * The regenerating enemy's runtime tick state. Present on an entity only while
 * it carries the behavior (an enemy whose config has no `regeneration` never
 * gets it); added at spawn and ticked by the EnemyRegenerationSystem.
 *
 * The heal fraction (`EnemyState.regenPercent`), the tick period
 * (`EnemyState.regenInterval`) and the flat HP/sec rate
 * (`EnemyState.regenFlat`) stay on the cold `EnemyState` (the enemy's static
 * config, like `EnemyState.phase` for the Phantom); this trait holds only the
 * per-tick baselines the system advances.
 *
 * `lastRegenTick` is the pause-adjusted simulation timestamp of the last
 * regeneration tick; `-1` means "no baseline yet" — the first system pass sets
 * it to the current simulation time without healing (a `0` baseline would
 * credit a mid-game spawn with healing for all time before it spawned). The
 * baseline must advance on every tick even at full health: gating the heal on
 * `health < maxHealth` alone would freeze the baseline, and the next injury
 * would heal for all the idle time in one burst.
 *
 * `lastFlatRegenTick` is the same baseline for the continuous flat HP/sec
 * heal, kept separate so the flat rate never double-counts the time the pulse
 * baseline already advanced.
 */
export const EnemyRegeneration = trait({
  lastRegenTick: -1,
  lastFlatRegenTick: -1,
});

export type EnemyRegenerationData = TraitRecord<typeof EnemyRegeneration>;
