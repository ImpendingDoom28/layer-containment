import { beforeEach, describe, expect, it } from "vitest";

import { getPlanetRadius } from "../../../utils/planetSurfaceMapping";
import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { towerActions } from "../actions/towerActions";
import { useGameStore } from "../../stores/useGameStore";
import type { Enemy, Tower, TowerConfig } from "../../types/game";
import { IsDisabled, IsTower, TowerGrid } from "../traits/tower";
import { testWorld } from "../world";
import { runCorrupterAuraSystem } from "./corrupterAuraSystem";

const basicConfig: TowerConfig = {
  id: "basic",
  name: "Basic",
  cost: 10,
  damage: 10,
  range: 2,
  fireRate: 1,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 5,
  color: "#fff",
  description: "",
  model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
  muzzle: { turretNode: "Azimuth", muzzle: { x: 0, y: 0.3731, z: 1.071 } },
};

const makeCorrupter = (id: number, x: number, z: number): Enemy => ({
  id,
  type: "corrupter",
  name: "C",
  health: 60,
  maxHealth: 60,
  speed: 1.3,
  reward: 18,
  color: "#3b82f6",
  size: 0.45,
  healthLoss: 2,
  pathProgress: 0,
  pathIndex: 0,
  x,
  z,
  upgrades: [],
  corrupterAura: { radius: 2 },
});

const findTowerById = (towerId: number) =>
  testWorld
    .query(IsTower)
    .find((e) => e.get(TowerGrid)?.id === towerId);

const isDisabled = (towerId: number): boolean => {
  const entity = findTowerById(towerId);
  return entity ? entity.has(IsDisabled) : false;
};

const spawnLevel = () =>
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize: 8,
    radius: getPlanetRadius(8, 1),
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints: [],
    totalWaves: 0,
    waveConfigs: [],
    boss: null,
    buildings: [],
    enemyWeights: null,
    waters: [],
    canyons: [],
    blockage: null,
    projectiles: [],
    quests: [],
  });

beforeEach(() => {
  enemyActions(testWorld).clearAllEnemies();
  for (const entity of testWorld.query(IsTower)) entity.destroy();
  spawnLevel();
  useGameStore.setState({
    gameStatus: "menu",
    towerTypes: { basic: basicConfig } as Record<Tower["type"], TowerConfig>,
  });
});

describe("runCorrupterAuraSystem", () => {
  it("disables a tower inside the field and re-enables it when the corrupter leaves", () => {
    const tower = towerActions(testWorld);
    // The tower sits at (1, 0), 1 unit from the corrupter's start — inside
    // the radius-2 field.
    tower.spawnTower(1, "basic", 1, 0, 1, 0);

    enemyActions(testWorld).spawnEnemy(makeCorrupter(1, 0, 0));
    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(true);

    // The corrupter advances to (4, 0): 3 units away, outside the field. The
    // system runs again and removes the tag.
    enemyActions(testWorld).updateEnemy(1, { x: 4, z: 0 });
    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(false);
  });

  it("leaves a tower outside the field untouched", () => {
    const tower = towerActions(testWorld);
    // The tower at (3, 0) is 3 units from the corrupter at (0, 0).
    tower.spawnTower(1, "basic", 3, 0, 3, 0);

    enemyActions(testWorld).spawnEnemy(makeCorrupter(1, 0, 0));
    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(false);
  });

  it("disables only the towers actually inside the field", () => {
    const tower = towerActions(testWorld);
    tower.spawnTower(1, "basic", 0, 0, 0, 0); // at the corrupter
    tower.spawnTower(2, "basic", 10, 10, 10, 10); // far away

    enemyActions(testWorld).spawnEnemy(makeCorrupter(1, 0, 0));
    runCorrupterAuraSystem(testWorld);

    expect(isDisabled(1)).toBe(true);
    expect(isDisabled(2)).toBe(false);
  });

  it("does nothing when there is no corrupter", () => {
    const tower = towerActions(testWorld);
    tower.spawnTower(1, "basic", 0, 0, 0, 0);

    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(false);
  });

  it("drops the field the moment the corrupter is removed", () => {
    const tower = towerActions(testWorld);
    tower.spawnTower(1, "basic", 1, 0, 1, 0);

    enemyActions(testWorld).spawnEnemy(makeCorrupter(1, 0, 0));
    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(true);

    enemyActions(testWorld).removeEnemy(1);
    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(false);
  });

  it("is config-driven: any enemy with a corrupterAura field disables towers (not just type 'corrupter')", () => {
    const tower = towerActions(testWorld);
    // The tower sits at (1, 0), 1 unit from the emitter's start.
    tower.spawnTower(1, "basic", 1, 0, 1, 0);

    // A `basic` enemy that carries the same `corrupterAura` field: the system
    // keys off the field's data, not the enemy's type, so this also disables
    // the tower (the schema allows the field on any enemy type).
    const basicWithField: Enemy = {
      ...makeCorrupter(2, 0, 0),
      id: 2,
      type: "basic",
    };
    enemyActions(testWorld).spawnEnemy(basicWithField);
    runCorrupterAuraSystem(testWorld);
    expect(isDisabled(1)).toBe(true);
  });
});
