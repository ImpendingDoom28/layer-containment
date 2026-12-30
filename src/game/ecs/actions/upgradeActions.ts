import { createActions } from "koota";

import type { EnemyUpgradeId } from "../../types/game";
import { IsRun, PendingUpgrade, UpgradeStack } from "../traits/gameRun";
import { countUpgradePicks } from "../../mechanics/enemyUpgradeTierEffects";
import { pickRandomDistinct } from "../../mechanics/pickRandomDistinct";

const CHOICE_COUNT = 3;
const MAX_PICKS = 3;

// The run's enemy-upgrade actions; the view submits a pick.
export const upgradeActions = createActions((world) => ({
  /** Appends one pick (max three per upgrade). */
  pickUpgrade: (id: EnemyUpgradeId): boolean => {
    const run = world.queryFirst(IsRun);
    const stack = run?.get(UpgradeStack);
    if (!run || !stack) return false;
    const offer = run.get(PendingUpgrade);
    if (offer && !offer.includes(id)) return false;
    if (countUpgradePicks(stack, id) >= MAX_PICKS) return false;
    run.set(UpgradeStack, [...stack, id]);
    if (offer) run.remove(PendingUpgrade);
    return true;
  },
}));

// The three random distinct choices the gate offers; always a fresh set.
export const getUpgradeChoiceOptions = (
  stack: readonly EnemyUpgradeId[],
  allUpgradeIds: readonly EnemyUpgradeId[],
  random: () => number
): EnemyUpgradeId[] => {
  const available = allUpgradeIds.filter(
    (uid) => countUpgradePicks(stack, uid) < MAX_PICKS
  );
  if (available.length === 0) return [];
  return pickRandomDistinct(
    available,
    Math.min(CHOICE_COUNT, available.length),
    random
  );
};
