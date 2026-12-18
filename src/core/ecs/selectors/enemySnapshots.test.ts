import { describe, expect, it } from "vitest";

import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { testWorld } from "../world";
import type { Enemy } from "../../types/game";
import { refreshEnemyRegistry } from "./enemySnapshots";

const basicLevel = () =>
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize: 8,
    radius: 50,
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints: [
      [
        { x: 0, y: 0, z: 0 },
        { x: 10, y: 0, z: 0 },
      ],
    ],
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

const makeBasic = (id: number): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 1,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 0,
  pathProgress: 0,
  pathIndex: 0,
  x: 0,
  z: 0,
  upgrades: [],
});

const makeCorrupter = (id: number): Enemy => ({
  ...makeBasic(id),
  type: "corrupter",
  name: "C",
  health: 60,
  maxHealth: 60,
  corrupterAura: { radius: 2 },
});

describe("refreshEnemyRegistry (pooled refresh)", () => {
  it("refreshes corrupterAura when a reused id is swapped between enemy types", () => {
    basicLevel();

    // The record is created from the corrupter, so it starts with the aura.
    enemyActions(testWorld).spawnEnemy(makeCorrupter(1));
    expect(refreshEnemyRegistry(testWorld).get(1)?.corrupterAura).toEqual({
      radius: 2,
    });

    // A re-spawn replaces the entity under the same id: the pooled record is
    // re-copied in place, so the absent aura must clear the stale value.
    enemyActions(testWorld).spawnEnemy(makeBasic(1));
    expect(refreshEnemyRegistry(testWorld).get(1)?.type).toBe("basic");
    expect(refreshEnemyRegistry(testWorld).get(1)?.corrupterAura).toBe(
      undefined
    );
  });
});
