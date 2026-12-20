import { cacheQuery, type World } from "koota";

import { EnemyState } from "../traits/enemy";
import { EnemyRegeneration } from "../traits/regeneration";

// The regen query, cached at module scope (the README's `cacheQuery` pattern):
// it runs every frame over every regenerating enemy, and the cached ref skips
// the per-call query hashing.
const enemyRegenerationQuery = cacheQuery(EnemyState, EnemyRegeneration);

/**
 * Ticks the regenerating enemies' health on the simulation clock.
 *
 * Runs in the gameplay-resolvable group, before the movement system (the regen
 * tick is a cold `EnemyState` write, so it stays off the movement pass's hot
 * path) and before the tower fire / damage pass (a healed enemy must not be
 * hit below the health it just recovered).
 *
 * A heal is a discrete pulse: every `regenInterval` seconds the enemy heals
 * `regenPercent` of its max health (the upgrade config defines both values per
 * tier; the cold `EnemyState` carries them). The per-enemy interval replaces
 * the old flat HP/sec rate, so a tier-3 enemy heals 15% every 10 s instead of
 * a constant 15 HP/s.
 *
 * The first pass on a freshly spawned enemy only establishes the baseline
 * (`lastRegenTick === -1`): it stamps the current simulation time without
 * healing, so an enemy never heals for time before it spawned. The baseline
 * must advance on every frame even at full health — gating the heal on
 * `health < maxHealth` alone would freeze the baseline, and the next injury
 * would heal for all the idle time in one burst. A frame that spans several
 * whole intervals applies one pulse per interval and keeps the fractional
 * remainder on the baseline, so a stalled frame never drops pulses.
 *
 * `updateEach` persists the in-place mutation of the iterated records (koota
 * re-writes the state objects it handed to the callback after it runs), so the
 * heal and the baseline need no intermediate entity list.
 */
export const runEnemyRegenerationSystem = (
  world: World,
  effectiveTime: number
): void => {
  world
    .query(enemyRegenerationQuery)
    .updateEach(([state, regen]) => {
      if (state.health <= 0) return;
      // The trait is added only for enemies whose config defines a
      // `regeneration`, but the cold fields are optional — guard them so the
      // heal never multiplies an undefined or divides by zero.
      const percent = state.regenPercent;
      const interval = state.regenInterval;
      if (!percent || percent <= 0 || !interval || interval <= 0) return;

      if (regen.lastRegenTick < 0) {
        // Baseline: no healing for time before the enemy spawned.
        regen.lastRegenTick = effectiveTime;
        return;
      }

      const elapsed = effectiveTime - regen.lastRegenTick;
      if (elapsed < interval) return;

      // A stalled frame can span several whole intervals (the simulation
      // forwards effective time without substeps), so apply one pulse per
      // elapsed interval and keep the fractional remainder on the baseline —
      // consuming the whole elapsed period would silently drop the extra
      // pulses.
      const pulses = Math.floor(elapsed / interval);
      regen.lastRegenTick += pulses * interval;
      if (state.health >= state.maxHealth) return;

      const healAmount = state.maxHealth * percent * pulses;
      state.health = Math.min(state.maxHealth, state.health + healAmount);
    });
};
