import type { EnemyUpgradeId, EnemyUpgradeStackTier } from "../core/types/game";

import { countUpgradePicks } from "./enemyUpgradeTierEffects";

/** One visual cluster per upgrade: the id plus its pick count (1-3). */
export type UpgradeStack = {
  id: EnemyUpgradeId;
  tier: EnemyUpgradeStackTier;
};

/** Derives per-upgrade pick stacks from the full stack, preserving order. */
export const getUpgradeStacks = (
  stack: readonly EnemyUpgradeId[]
): UpgradeStack[] => {
  const seen: EnemyUpgradeId[] = [];
  const result: UpgradeStack[] = [];
  for (const id of stack) {
    if (seen.includes(id)) continue;
    seen.push(id);
    const count = countUpgradePicks(stack, id);
    result.push({ id, tier: Math.min(count, 3) as EnemyUpgradeStackTier });
  }
  return result;
};
