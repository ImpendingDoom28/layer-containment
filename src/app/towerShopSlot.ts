import { TOWER_SHOP_BINDINGS } from "./keybindingsConstants";
import type { TowerConfig, TowerType } from "../game/types/game";

export const MAX_TOWER_SHOP_SLOTS = TOWER_SHOP_BINDINGS.length;

const compareByCost = (a: TowerConfig, b: TowerConfig): number =>
  a.cost - b.cost;

/** The tower types in the exact order the shop renders them (by ascending cost). */
export const getTowerShopSlots = (
  towerTypes: Record<TowerType, TowerConfig> | null
): TowerType[] =>
  Object.values(towerTypes ?? {})
    .sort(compareByCost)
    .slice(0, MAX_TOWER_SHOP_SLOTS)
    .map((tower) => tower.id);

/** The tower type bound to a 1-based shop slot; null beyond the roster. */
export const getTowerTypeForShopSlot = (
  towerTypes: Record<TowerType, TowerConfig> | null,
  slot: number
): TowerType | null => getTowerShopSlots(towerTypes)[slot - 1] ?? null;
