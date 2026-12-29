import { beforeEach, describe, expect, it } from "vitest";

import { getPositionAlongMultiplePaths, getPathLength } from "../../../utils/pathUtils";
import { runPathSwapSystem } from "./pathSwapSystem";
import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import { PathSwap } from "../traits/pathSwap";
import { Position } from "../traits/position";
import { testWorld } from "../world";
import type { Enemy, PathWaypoint } from "../../../core/types/game";

// Path A is 33 world units, path B 34; same progress fraction lands on the
// same z row on both paths.
const pathA: PathWaypoint[] = [
  { x: -6.5, y: 0, z: -9.5 },
  { x: -6.5, y: 0, z: -5.5 },
  { x: -2.5, y: 0, z: -5.5 },
  { x: -2.5, y: 0, z: -1.5 },
  { x: -6.5, y: 0, z: -1.5 },
  { x: -6.5, y: 0, z: 2.5 },
  { x: -0.5, y: 0, z: 2.5 },
  { x: -0.5, y: 0, z: 6.5 },
  { x: -0.5, y: 0, z: 9.5 },
];
const pathB: PathWaypoint[] = [
  { x: 6.5, y: 0, z: -9.5 },
  { x: 6.5, y: 0, z: -5.5 },
  { x: 2.5, y: 0, z: -5.5 },
  { x: 2.5, y: 0, z: -1.5 },
  { x: 6.5, y: 0, z: -1.5 },
  { x: 6.5, y: 0, z: 2.5 },
  { x: -0.5, y: 0, z: 2.5 },
  { x: -0.5, y: 0, z: 6.5 },
  { x: -0.5, y: 0, z: 9.5 },
];
const pathWaypoints = [pathA, pathB];
// z = -1.5 row is at 12/33 of the path.
const SWAP_PROGRESS = 12 / 33;
// Telegraph wind-up: enemy stands still this long before the jump.
const TELEGRAPH = 1;
// Arrival burst: the trait lingers this long after a cross.
const ARRIVAL = 0.45;

const makeEnemy = (id: number, overrides: Partial<Enemy> = {}): Enemy => ({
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
  x: 0,
  z: 0,
  upgrades: [],
  ...overrides,
});

const run = (time: number) =>
  runPathSwapSystem(testWorld, { simulationTimeSeconds: time });

describe("pathSwapSystem", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    // The system reads paths from the level entity.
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

  const spawnWithSwap = (
    progress: number,
    pathIndex = 0,
    swaps: { atProgress: number; targetPathIndex: number }[] = [
      { atProgress: SWAP_PROGRESS, targetPathIndex: 1 },
    ]
  ) => {
    // Spawn at the enemy's real path position so the Position trait matches.
    const point = getPositionAlongMultiplePaths(
      pathWaypoints,
      pathIndex,
      progress
    );
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, {
        pathProgress: progress,
        pathIndex,
        x: point.x,
        z: point.z,
      })
    );
    entity.add(
      PathSwap({ swaps, nextSwap: 0, telegraphReadyAt: 0, lastCrossAt: 0 })
    );
    return entity;
  };

  it("telegraphs, holds, then jumps when the threshold is crossed", () => {
    const entity = spawnWithSwap(SWAP_PROGRESS + 0.001);

    // Threshold crossed: telegraph opens, no jump yet.
    run(0);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.has(PathSwap)).toBe(true);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBeCloseTo(TELEGRAPH);

    // Mid-telegraph: enemy still holds.
    run(0.5);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.has(PathSwap)).toBe(true);

    // Telegraph is up: the cross fires, keeping progress.
    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.get(EnemyMotion)!.pathProgress).toBeCloseTo(SWAP_PROGRESS);
    expect(entity.get(PathSwap)!.lastCrossAt).toBeCloseTo(TELEGRAPH);
    const landed = getPositionAlongMultiplePaths(
      pathWaypoints,
      1,
      SWAP_PROGRESS
    );
    // Same fraction on path B is the counterpart on the same row.
    expect(landed.z).toBeCloseTo(-1.5);
    expect(landed.x).toBeCloseTo(2.86, 1);
    // The trait lingers for the arrival burst.
    expect(entity.get(PathSwap)!.nextSwap).toBe(
      entity.get(PathSwap)!.swaps.length
    );
    expect(entity.has(PathSwap)).toBe(true);
    // Once the burst window elapses the trait is dropped.
    run(TELEGRAPH + ARRIVAL);
    run(TELEGRAPH + ARRIVAL + 0.1);
    expect(entity.has(PathSwap)).toBe(false);
  });

  it("does not open a telegraph before the threshold", () => {
    const entity = spawnWithSwap(SWAP_PROGRESS - 0.05);

    run(0);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.has(PathSwap)).toBe(true);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBe(0);

    run(0.5);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBe(0);
  });

  it("does not re-fire once the cross is done", () => {
    const entity = spawnWithSwap(SWAP_PROGRESS + 0.001);
    run(0);
    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.has(PathSwap)).toBe(true); // lingering for the arrival burst

    // A later pass must not touch the path again.
    run(TELEGRAPH + 0.5);
    run(TELEGRAPH + 0.6);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.has(PathSwap)).toBe(false);
  });

  it("opens the next telegraph only once its threshold is reached", () => {
    const swaps = [
      { atProgress: 0.36, targetPathIndex: 1 },
      { atProgress: 0.4, targetPathIndex: 0 },
    ];

    // Past only the first rule; the second (0.4) is not yet reached.
    const entity = spawnWithSwap(0.38, 0, swaps);
    run(0);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBeCloseTo(TELEGRAPH);
    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.has(PathSwap)).toBe(true);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBe(0);
  });

  it("telegraphs and performs both crosses when both are due", () => {
    const swaps = [
      { atProgress: 0.36, targetPathIndex: 1 },
      { atProgress: 0.4, targetPathIndex: 0 },
    ];

    // Past both rules: both telegraph right away.
    const entity = spawnWithSwap(0.45, 0, swaps);
    run(0);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBeCloseTo(TELEGRAPH);

    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.has(PathSwap)).toBe(true);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBeCloseTo(2 * TELEGRAPH);

    run(2 * TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    // The trait lingers for the arrival burst, then drops.
    expect(entity.has(PathSwap)).toBe(true);
    run(2 * TELEGRAPH + ARRIVAL);
    run(2 * TELEGRAPH + ARRIVAL + 0.1);
    expect(entity.has(PathSwap)).toBe(false);
  });

  it("drops the ability when the enemy reaches the path end", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: 1 })
    );
    entity.add(
      PathSwap({
        swaps: [{ atProgress: 0.5, targetPathIndex: 1 }],
        nextSwap: 0,
        telegraphReadyAt: 0,
        lastCrossAt: 0,
      })
    );

    run(0);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.has(PathSwap)).toBe(false);
  });

  it("consumes an invalid target rule without re-assigning", () => {
    const swaps = [
      { atProgress: 0.4, targetPathIndex: 5 }, // invalid path
      { atProgress: 0.6, targetPathIndex: 1 },
    ];

    // Invalid first rule: telegraphed, consumed without moving.
    let entity = spawnWithSwap(0.5, 0, swaps);
    run(0);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBeCloseTo(TELEGRAPH);
    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    expect(entity.has(PathSwap)).toBe(true);
    expect(entity.get(PathSwap)!.telegraphReadyAt).toBe(0);

    // The second (valid) rule fires after its own telegraph.
    enemyActions(testWorld).clearAllEnemies();
    entity = spawnWithSwap(0.65, 0, swaps);
    run(0);
    run(TELEGRAPH);
    run(2 * TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    // The trait lingers for the arrival burst, then drops.
    expect(entity.has(PathSwap)).toBe(true);
    run(2 * TELEGRAPH + ARRIVAL);
    run(2 * TELEGRAPH + ARRIVAL + 0.1);
    expect(entity.has(PathSwap)).toBe(false);
  });

  it("re-places the enemy on the new path the moment it jumps (chained telegraph)", () => {
    const swaps = [
      { atProgress: 0.36, targetPathIndex: 1 },
      { atProgress: 0.361, targetPathIndex: 0 },
    ];

    // The second rule is telegraphed on the same pass; the jump itself must
    // re-place the enemy.
    const entity = spawnWithSwap(0.45, 0, swaps);
    run(0);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    // Still on path A while the first telegraph is up.
    const onA = getPositionAlongMultiplePaths(pathWaypoints, 0, 0.45);
    expect(entity.get(Position)!.x).toBeCloseTo(onA.x, 2);

    // After the first jump the enemy is on path B.
    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    const onB = getPositionAlongMultiplePaths(pathWaypoints, 1, 0.45);
    expect(entity.get(Position)!.x).toBeCloseTo(onB.x, 2);
    expect(entity.get(Position)!.z).toBeCloseTo(onB.z, 2);

    run(2 * TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
    // The trait lingers for the arrival burst, then drops.
    expect(entity.has(PathSwap)).toBe(true);
    run(2 * TELEGRAPH + ARRIVAL);
    run(2 * TELEGRAPH + ARRIVAL + 0.1);
    expect(entity.has(PathSwap)).toBe(false);
  });

  it("preserves the speed-ramp distance on a jump (a swap is not travel)", () => {
    // The jump must leave the accumulator untouched so a swap alone neither
    // grants nor delays a ramp tier. Custom level: short path A (10 units) and
    // long path B (100 units) so the preserved distance is observable.
    const longPath: PathWaypoint[] = [
      { x: -6.5, y: 0, z: -9.5 },
      { x: 93.5, y: 0, z: -9.5 },
    ];
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
      gridSize: 10,
      radius: 50,
      gridOffset: 0,
      tileSize: 1,
      pathWaypoints: [pathA, longPath],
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

    const swaps = [{ atProgress: 0.36, targetPathIndex: 1 }];
    const entity = spawnWithSwap(0.37, 0, swaps);
    // Seed accumulator (`set`: `entity.get` returns a copy).
    const lengthA = getPathLength(pathA);
    entity.set(EnemyMotion, { speedRampDistance: 0.37 * lengthA });

    // Accumulator is preserved (0.37 of path A's length, NOT rescaled).
    run(0);
    run(TELEGRAPH);
    expect(entity.get(EnemyState)!.pathIndex).toBe(1);
    expect(entity.get(EnemyMotion)!.speedRampDistance).toBeCloseTo(
      0.37 * lengthA
    );
  });

  it("leaves enemies without the trait alone", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: SWAP_PROGRESS + 0.001 })
    );
    run(0);
    expect(entity.get(EnemyState)!.pathIndex).toBe(0);
  });
});
