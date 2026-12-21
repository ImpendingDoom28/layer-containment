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
 * A regenerating enemy heals continuously: every frame it recovers `regenFlat`
 * flat HP per second (the upgrade config defines it per tier; the cold
 * `EnemyState` carries it) — e.g. tier I heals 7.5 HP per second.
 *
 * The first pass on a freshly spawned enemy only establishes the baseline
 * (`lastRegenTick === -1`): it stamps the current simulation time without
 * healing, so an enemy never heals for time before it spawned. The baseline
 * must advance on every frame even at full health — gating the heal on
 * `health < maxHealth` alone would freeze the baseline, and the next injury
 * would heal for all the idle time in one burst.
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
      // `regeneration`, but the cold field is optional — guard it so the heal
      // never multiplies an undefined, and clamp a nonpositive rate from a
      // level config to zero so it can never subtract health.
      const flat = state.regenFlat && state.regenFlat > 0 ? state.regenFlat : 0;
      if (flat <= 0) {
        return;
      }

      if (regen.lastRegenTick < 0) {
        // Baseline: no healing for time before the enemy spawned.
        regen.lastRegenTick = effectiveTime;
        return;
      }

      const elapsed = effectiveTime - regen.lastRegenTick;
      if (elapsed <= 0) return;
      regen.lastRegenTick = effectiveTime;
      if (state.health >= state.maxHealth) return;

      const healAmount = flat * elapsed;
      state.health = Math.min(state.maxHealth, state.health + healAmount);
    });
};
