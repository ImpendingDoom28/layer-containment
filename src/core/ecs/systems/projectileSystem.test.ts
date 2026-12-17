import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { projectileActions } from "../actions/projectileActions";
import { getEnemySnapshots } from "../selectors/enemySnapshots";
import {
  projectileExplosionReceipt,
  projectileHitReceipt,
} from "../traits/event";
import { testWorld, world } from "../world";
import { getPlanetRadius } from "../../../utils/planetSurfaceMapping";
import type { Enemy } from "../../types/game";
import { runProjectiles } from "./projectileSystem";

const baseEnemy = (id: number, x: number, z: number): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 1,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  pathProgress: 0,
  pathIndex: 0,
  x,
  z,
  upgrades: [],
});

const frame = {
  deltaSeconds: 0.016,
  simulationTimeSeconds: 1,
  canResolveGameplay: true,
};

const config = { hitThreshold: 20, beamDuration: 0.15 };

// The projectile system reads the level's static data (the planet radius,
// the path waypoints) from the `IsLevel` entity. A zero-sized level maps
// every flat point to the same pole, which is all these tests need.
const spawnLevel = (targetWorld = world) => {
  levelActions(targetWorld).spawnLevelEntity({
    run: 1,
    gridSize: 0,
    radius: getPlanetRadius(0, 1),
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
};

const clearWorld = (targetWorld = world) => {
  enemyActions(targetWorld).clearAllEnemies();
  projectileActions(targetWorld).clearProjectiles();
  for (const entity of targetWorld.query(projectileExplosionReceipt))
    entity.destroy();
  for (const entity of targetWorld.query(projectileHitReceipt))
    entity.destroy();
};

describe("runProjectiles receipts", () => {
  beforeEach(() => {
    clearWorld(world);
    clearWorld(testWorld);
    spawnLevel(world);
    spawnLevel(testWorld);
  });

  afterEach(() => {
    clearWorld(world);
    clearWorld(testWorld);
  });

  it("raises a projectile explosion receipt for a rocket detonation", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 3, -2));
    projectileActions(world).spawnProjectile({
      id: 1,
      towerId: 1,
      towerType: "brl",
      projectileType: "rocket",
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 3,
      targetY: 0,
      targetZ: -2,
      targetId: 1,
      damage: 10,
      speed: 5,
      range: 5,
      color: "#fff",
      aoeRadius: 2,
    });

    // The rocket's ballistic arc takes ~1.24s of flight time (0.35 + the
    // distance's lobe, scaled by the reference speed); step enough frames to
    // land it.
    for (let i = 0; i < 120; i += 1) {
      runProjectiles(world, frame, config);
    }

    expect(world.query(projectileHitReceipt).length).toBe(1);
    expect(world.query(projectileExplosionReceipt).length).toBe(1);
    expect(
      world
        .query(projectileExplosionReceipt)[0]!
        .get(projectileExplosionReceipt)
    ).toEqual(
      expect.objectContaining({
        projectileId: 1,
        towerType: "brl",
        worldPosition: { x: 3, y: 0, z: -2 },
      })
    );
  });

  it("raises a projectile explosion receipt for an aoe shot", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 1, 1));
    projectileActions(world).spawnProjectile({
      id: 1,
      towerId: 1,
      towerType: "brl",
      projectileType: "aoe",
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 1,
      targetY: 0,
      targetZ: 1,
      targetId: 1,
      damage: 10,
      speed: 5,
      range: 5,
      color: "#fff",
      aoeRadius: 3,
    });

    runProjectiles(world, frame, config);

    expect(world.query(projectileExplosionReceipt).length).toBe(1);
  });

  it("does not raise an explosion receipt for a single-target hit", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 0, 0));
    projectileActions(world).spawnProjectile({
      id: 1,
      towerId: 1,
      towerType: "basic",
      projectileType: "single",
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      targetId: 1,
      damage: 10,
      speed: 5,
      range: 5,
      color: "#fff",
    });

    runProjectiles(world, frame, config);

    expect(world.query(projectileHitReceipt).length).toBe(1);
    expect(getEnemySnapshots(world)[0]!.health).toBe(90);
    expect(world.query(projectileExplosionReceipt).length).toBe(0);
  });

  it("raises the receipts on the passed world, not the singleton", () => {
    // A session can run on an alternate world (e.g. `testWorld` in tests),
    // and the sink drains that world's receipts — so the system must spawn
    // them on the world it was given.
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 2, 1));
    projectileActions(testWorld).spawnProjectile({
      id: 1,
      towerId: 1,
      towerType: "brl",
      projectileType: "rocket",
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 2,
      targetY: 0,
      targetZ: 1,
      targetId: 1,
      damage: 10,
      speed: 5,
      range: 5,
      color: "#fff",
      aoeRadius: 2,
    });

    // The rocket's ballistic arc takes ~1.24s of flight time; step enough
    // frames to land it.
    for (let i = 0; i < 120; i += 1) {
      runProjectiles(testWorld, frame, config);
    }

    expect(testWorld.query(projectileHitReceipt).length).toBe(1);
    expect(testWorld.query(projectileExplosionReceipt).length).toBe(1);
    expect(world.query(projectileHitReceipt).length).toBe(0);
    expect(world.query(projectileExplosionReceipt).length).toBe(0);
  });

  it("does not raise an explosion receipt for a beam hit", () => {
    enemyActions(world).spawnEnemy(baseEnemy(1, 0, 0));
    projectileActions(world).spawnProjectile({
      id: 1,
      towerId: 1,
      towerType: "laser",
      projectileType: "beam",
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      targetId: 1,
      damage: 10,
      speed: 5,
      range: 5,
      color: "#fff",
      pierceEnemyIds: [1],
    });

    runProjectiles(world, frame, config);

    expect(world.query(projectileExplosionReceipt).length).toBe(0);
  });
});