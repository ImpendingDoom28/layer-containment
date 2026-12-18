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
import { useLevelStore } from "../stores/useLevelStore";
import type { Enemy, PathWaypoint } from "../types/game";

// Two parallel 10-unit paths (a mirror pair) — the second is the swap target.
// Straight lines keep the landing math trivial to assert: any progress on a
// path sits on its constant z row, so the swap is unambiguous.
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
 * Drives the two portable systems in the pipeline's per-pass order (the path
 * swap, then movement). Both read the level's paths and radius exclusively from
 * the `IsLevel` entity — they never touch a store — so this is the slice of the
 * pipeline that runs on a bare `testWorld` with no zustand.
 */
const tick = (deltaSeconds: number, simulationTimeSeconds: number): void => {
  runPathSwapSystem(testWorld, { simulationTimeSeconds });
  runEnemyMovementSystem(testWorld, deltaSeconds, simulationTimeSeconds, {
    onEnemyReachEnd: null,
    canFinish: true,
  });
};

// The whole point of the level entity: the simulation's level data lives on the
// world, so a test (or a headless worker) can drive the pipeline with one
// `spawnLevelEntity` call and no level store at all. This locks that in.
describe("ecs pipeline portability (testWorld + one level entity, zero zustand)", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    // The single `spawnLevelEntity` call is the entire level setup: the paths,
    // grid, and radius are published on the world entity, nothing else.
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

    // The pipeline's level source is the entity, not the store.
    expect(getLevel(testWorld)).not.toBeNull();

    // Advance ~2s of simulation (0.2s frames): the enemy walks to the mid-path
    // threshold, telegraphs for a second, then crosses onto path 1 keeping its
    // progress — entirely off the level entity's waypoints.
    for (let t = 0; t <= 2.0001; t += 0.2) {
      tick(0.2, t);
    }

    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    // On path 1 (the z = 4 row) — the swap landed it on the other lane.
    expect(entity.get(Position)!.z).toBeCloseTo(4, 5);

    // The portability proof: no zustand store carried the level's data. The
    // level store is still its fresh, unloaded state — every read above came
    // from the `IsLevel` entity, so the pipeline needs no level store to run.
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(useLevelStore.getState().pathWaypoints).toEqual([]);
    expect(useLevelStore.getState().totalWaves).toBe(0);
  });
});
