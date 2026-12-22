import type { Tower } from "../types/game";

/**
 * A tower placed in the current build phase refunds fully; earlier-phase
 * towers sell at the `towerSellPriceMultiplier` fraction of cost.
 */
export const getTowerSellPrice = (
  tower: Tower,
  towerSellPriceMultiplier: number
): number =>
  tower.placedBetweenWaves
    ? tower.cost
    : Math.floor(tower.cost * towerSellPriceMultiplier);
