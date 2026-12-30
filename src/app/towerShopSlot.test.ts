import { describe, expect, it } from "vitest";

import type { TowerConfig, TowerType } from "../game/types/game";
import {
  MAX_TOWER_SHOP_SLOTS,
  getTowerShopSlots,
  getTowerTypeForShopSlot,
} from "./towerShopSlot";

const makeTowerConfig = (id: TowerType, cost: number): TowerConfig => ({
  id,
  name: id,
  cost,
  damage: 1,
  range: 2,
  fireRate: 1,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 5,
  color: "#fff",
  description: "",
  model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
  muzzle: { turretNode: "Azimuth", muzzle: { x: 0, y: 0, z: 0 } },
});

const catalog = (entries: Array<[TowerType, number]>) =>
  Object.fromEntries(
    entries.map(([id, cost]) => [id, makeTowerConfig(id, cost)])
  ) as Record<TowerType, TowerConfig>;

describe("getTowerShopSlots", () => {
  it("orders towers by ascending cost, like the shop", () => {
    const towerTypes = catalog([
      ["laser", 30],
      ["basic", 10],
      ["brl", 20],
    ]);

    expect(getTowerShopSlots(towerTypes)).toEqual(["basic", "brl", "laser"]);
  });

  it("returns an empty list without a catalog", () => {
    expect(getTowerShopSlots(null)).toEqual([]);
  });

  it("caps the roster at the hotkey slot count", () => {
    const towerTypes = catalog([
      ["basic", 1],
      ["slow", 2],
      ["brl", 3],
      ["laser", 4],
      ["relay", 5],
      ["chain", 6],
      ["sniper", 7],
    ]);

    expect(getTowerShopSlots(towerTypes)).toHaveLength(
      MAX_TOWER_SHOP_SLOTS
    );
  });
});

describe("getTowerTypeForShopSlot", () => {
  const towerTypes = catalog([
    ["laser", 30],
    ["basic", 10],
    ["brl", 20],
  ]);

  it("maps 1-based slots to the cost-ordered roster", () => {
    expect(getTowerTypeForShopSlot(towerTypes, 1)).toBe("basic");
    expect(getTowerTypeForShopSlot(towerTypes, 2)).toBe("brl");
    expect(getTowerTypeForShopSlot(towerTypes, 3)).toBe("laser");
  });

  it("returns null for slots beyond the roster", () => {
    expect(getTowerTypeForShopSlot(towerTypes, 4)).toBeNull();
    expect(getTowerTypeForShopSlot(null, 1)).toBeNull();
  });
});
