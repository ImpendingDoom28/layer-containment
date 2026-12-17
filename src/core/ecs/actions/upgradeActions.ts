import { createActions } from "koota";

import type { EnemyUpgradeId } from "../../types/game";
import { IsRun, UpgradeStack } from "../traits/gameRun";
import { countUpgradePicks } from "../../../utils/enemyUpgradeTierEffects";
import { pickRandomDistinct } from "../../../utils/pickRandomDistinct";

const CHOICE_COUNT = 3;
const MAX_PICKS = 3;

/**
 * The run's enemy-upgrade actions: the pick stack lives on the run entity's
 * `UpgradeStack` trait (the world is the source of truth — the old
 * `useUpgradeStore` mirror is gone). `pickUpgrade` validates the pick against
 * the stack and appends it; the gate's choice options are derived by the
 * view from the catalog and the stack, so no option list is stored.
 */
export const upgradeActions = createActions((world) => ({
  /** Appends one pick of `id` to the run's upgrade stack (max three picks). */
  pickUpgrade: (id: EnemyUpgradeId): boolean => {
    const run = world.queryFirst(IsRun);
    const stack = run?.get(UpgradeStack);
    if (!run || !stack) return false;
    if (countUpgradePicks(stack, id) >= MAX_PICKS) return false;
    run.set(UpgradeStack, [...stack, id]);
    return true;
  },
}));

/**
 * The three random distinct choices the upgrade gate offers for the given
 * catalog (the Unstoppable option is pre-filtered by the caller — it only
 * counters a placed slow tower). Derived from the stack, not stored: the
 * gate's "already maxed" filter and the random draw both read the current
 * stack, so a reopened gate always offers a fresh set.
 */
export const getUpgradeChoiceOptions = (
  stack: readonly EnemyUpgradeId[],
  allUpgradeIds: readonly EnemyUpgradeId[]
): EnemyUpgradeId[] => {
  const available = allUpgradeIds.filter(
    (uid) => countUpgradePicks(stack, uid) < MAX_PICKS
  );
  if (available.length === 0) return [];
  return pickRandomDistinct(available, Math.min(CHOICE_COUNT, available.length));
};
