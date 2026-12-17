import type { TowerConfig, TowerType } from "../types/game";

export const MAX_TOWER_SHOP_SLOTS = 6;

const compareByCost = (a: TowerConfig, b: TowerConfig): number =>
  a.cost - b.cost;

/**
 * The tower types in the exact order the shop renders them (by ascending
 * cost) — the same ordering the hotkey slots and the shop's hint badges
 * derive their mapping from, so all three always agree.
 */
export const getTowerShopSlots = (
  towerTypes: Record<TowerType, TowerConfig> | null
): TowerType[] =>
  Object.values(towerTypes ?? {})
    .sort(compareByCost)
    .slice(0, MAX_TOWER_SHOP_SLOTS)
    .map((tower) => tower.id);

/**
 * The tower type bound to a 1-based shop slot (hotkey `selectTower<N>`).
 * Returns null when the slot is beyond the current shop roster.
 */
export const getTowerTypeForShopSlot = (
  towerTypes: Record<TowerType, TowerConfig> | null,
  slot: number
): TowerType | null => getTowerShopSlots(towerTypes)[slot - 1] ?? null;