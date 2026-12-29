import { createWorld } from "koota";
import { expect, it } from "vitest";

import { towerActions } from "./towerActions";
import { TowerTargeting, IsTower } from "../traits/tower";

it("isolates same-id towers, updates, replacement and cleanup between worlds", () => {
  const first = createWorld();
  const second = createWorld();
  try {
    const a = towerActions(first).spawnTower(1, "basic", 0, 0, 0, 0);
    const b = towerActions(second).spawnTower(1, "basic", 1, 1, 1, 1);
    expect(a.isAlive()).toBe(true);
    towerActions(second).updateTowerTargeting(1, "highest");
    expect(a.get(TowerTargeting)?.value).toBe("nearest");
    expect(b.get(TowerTargeting)?.value).toBe("highest");
    const replacement = towerActions(second).spawnTower(1, "basic", 2, 2, 2, 2);
    expect(b.isAlive()).toBe(false);
    expect(a.isAlive()).toBe(true);
    towerActions(first).clearAllTowers();
    expect(replacement.isAlive()).toBe(true);
    towerActions(second).clearAllTowers();
    expect(second.query(IsTower)).toHaveLength(0);
  } finally {
    first.destroy();
    second.destroy();
  }
});
