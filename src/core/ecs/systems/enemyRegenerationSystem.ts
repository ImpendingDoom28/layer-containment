import { cacheQuery, type World } from "koota";

import { EnemyState } from "../traits/enemy";
import { EnemyRegeneration } from "../traits/regeneration";

// Cached at module scope to skip per-call query hashing.
const enemyRegenerationQuery = cacheQuery(EnemyState, EnemyRegeneration);

/**
 * Heals `regenFlat` HP/sec. The first pass only stamps the baseline (no
 * healing for time before spawn); the baseline advances every frame even at
 * full health, or the next injury would heal for all idle time at once.
 */
export const runEnemyRegenerationSystem = (
  world: World,
  effectiveTime: number
): void => {
  world
    .query(enemyRegenerationQuery)
    .updateEach(([state, regen]) => {
      if (state.health <= 0) return;
      // Guard against undefined and clamp a nonpositive rate to zero.
      const flat = state.regenFlat && state.regenFlat > 0 ? state.regenFlat : 0;
      if (flat <= 0) {
        return;
      }

      if (regen.lastRegenTick < 0) {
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
