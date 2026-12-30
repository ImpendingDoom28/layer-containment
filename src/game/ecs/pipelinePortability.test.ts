import { beforeEach, describe, expect, it } from "vitest";

import { enemyActions } from "./actions/enemyActions";
import { levelActions } from "./actions/levelActions";
import { getLevel } from "./selectors/level";
import { runEnemyMovementSystem } from "./systems/enemyMovementSystem";
import { runPathSwapSystem } from "./systems/pathSwapSystem";
import { EnemyState } from "./traits/enemy";
import { PathSwap } from "./traits/pathSwap";
import { Position } from "./traits/position";
import { testWorld } from "./world";
import { useLevelStore } from "../../app/stores/useLevelStore";
import type { Enemy, PathWaypoint } from "../types/game";

// Two parallel 10-unit paths (the second is the swap target); straight lines
// keep the landing math trivial to assert.
const pathWaypoints: PathWaypoint[][] = [
  [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 0, z: 0 },
  ],
  [
    { x: 0, y: 0, z: 4 },
    { x: 10, y: 0, z: 4 },
  ],
];

const makeEnemy = (id: number, overrides: Partial<Enemy> = {}): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 10,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  pathProgress: 0,
  pathIndex: 0,
  x: 0,
  z: 0,
  upgrades: [],
  ...overrides,
});

/**
 * Drives the path-swap and movement systems in the pipeline's per-pass order;
 * both read level data exclusively from the `IsLevel` entity (no zustand).
 */
const tick = (deltaSeconds: number, simulationTimeSeconds: number): void => {
  runPathSwapSystem(testWorld, { simulationTimeSeconds });
  runEnemyMovementSystem(testWorld, deltaSeconds, simulationTimeSeconds, {
    onEnemyReachEnd: null,
    canFinish: true,
  });
};

// Locks in the portability contract: one `spawnLevelEntity` call, no level store.
describe("ecs pipeline portability (testWorld + one level entity, zero zustand)", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    // The single `spawnLevelEntity` call is the entire level setup.
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
      gridSize: 10,
      radius: 50,
      gridOffset: 0,
      tileSize: 1,
      pathWaypoints,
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
  });

  it("drives movement and the path-swap from the level entity alone", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    entity.add(
      PathSwap({
        swaps: [{ atProgress: 0.5, targetPathIndex: 1 }],
        nextSwap: 0,
        telegraphReadyAt: 0,
        lastCrossAt: 0,
      })
    );

    expect(getLevel(testWorld)).not.toBeNull();

    // Advance ~2s: the enemy telegraphs, then crosses onto path 1 keeping progress.
    for (let t = 0; t <= 2.0001; t += 0.2) {
      tick(0.2, t);
    }

    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.get(Position)!.z).toBeCloseTo(4, 5);

    // The portability proof: the level store is still fresh/unloaded.
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
  });
});
