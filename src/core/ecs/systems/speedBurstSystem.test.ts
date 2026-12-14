import { beforeEach, describe, expect, it } from "vitest";

import { runEnemyMovementSystem } from "./enemyMovementSystem";
import { runSpeedBurstSystem } from "./speedBurstSystem";
import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import {
  SPEED_BURST_WINDOW_SECONDS,
  SpeedBurst,
  getSpeedBurstMultiplier,
  type SpeedBurstData,
} from "../traits/speedBurst";
import { testWorld } from "../world";
import type { Enemy, PathWaypoint } from "../../../core/types/game";

// A single straight path, 100 world units long (one step is 5 units of
// ground at the level's tileSize of 1, so the enemy crosses 20 burst steps
// before reaching the end).
const path: PathWaypoint[][] = [
  [
    { x: 0, y: 0, z: 0 },
    { x: 100, y: 0, z: 0 },
  ],
];
const PATH_LENGTH = 100;

const BURST_CONFIG = {
  tilesPerStep: 5,
  baseMultiplier: 1.5,
  multiplierGrowth: 1.15,
  maxMultiplier: 2.5,
};
const burstData: SpeedBurstData = {
  config: BURST_CONFIG,
  steps: 0,
  burstUntil: 0,
};

const makeEnemy = (id: number, overrides: Partial<Enemy> = {}): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 60,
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

const spawnLevel = (): void =>
  levelActions(testWorld).spawnLevelEntity({
    gridSize: 10,
    radius: 50,
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints: path,
    totalWaves: 0,
    waveConfigs: [],
    boss: null,
    buildings: [],
    enemyWeights: null,
    quests: [],
  });

const opts = { onEnemyReachEnd: null, canFinish: true };

/**
 * One pipeline frame: the speed-burst system stamps the tier from last
 * frame's accumulated distance, then movement advances (applying the
 * in-flight window's multiplier and accumulating the distance it covers).
 * Mirrors `runSimulationPipeline`'s order.
 */
const tick = (t: number, delta: number): void => {
  runSpeedBurstSystem(testWorld, { simulationTimeSeconds: t });
  runEnemyMovementSystem(testWorld, delta, t, opts);
};

/**
 * Spawns an enemy with the ability, seeded at a covered distance (the
 * accumulator the movement system maintains — tests that need a specific
 * starting position set it here rather than only `pathProgress`).
 */
const spawnWithBurst = (coveredDistance = 0) => {
  const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
  entity.get(EnemyMotion)!.speedBurstDistance = coveredDistance;
  entity.add(SpeedBurst({ ...burstData }));
  return entity;
};

describe("speedBurstSystem", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    spawnLevel();
  });

  it("stamps a burst window at each 5-tile step and advances the tier", () => {
    const entity = spawnWithBurst();
    expect(entity.get(SpeedBurst)!.steps).toBe(0);

    // First frame: nothing covered yet, so no step fires.
    tick(0, 0.1);
    expect(entity.get(SpeedBurst)!.steps).toBe(0);

    // The enemy has covered 0.06 * 100 = 6 units (one 5-tile step): the first
    // window fires and is stamped one window of sim time ahead.
    tick(0.1, 0.1);
    expect(entity.get(SpeedBurst)!.steps).toBe(1);
    expect(entity.get(SpeedBurst)!.burstUntil).toBeCloseTo(
      0.1 + SPEED_BURST_WINDOW_SECONDS
    );

    // The next frame it has covered more than a full step, so the catch-up
    // loop advances the tier (multiple windows in one pass) and refreshes the
    // window to the latest step's sim time.
    tick(0.2, 0.1);
    expect(entity.get(SpeedBurst)!.steps).toBeGreaterThanOrEqual(2);
    expect(entity.get(SpeedBurst)!.burstUntil).toBeCloseTo(
      0.2 + SPEED_BURST_WINDOW_SECONDS
    );
  });

  it("multiplies speed only while a burst window is in flight", () => {
    // A live window (burstUntil in the future): the movement runs at the
    // tier-1 multiplier, so progress advances by speed * 1.5 / pathLength.
    let entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    entity.add(SpeedBurst({ ...burstData, steps: 1, burstUntil: 10 }));
    runEnemyMovementSystem(testWorld, 0.1, 0, opts);
    expect(entity.get(EnemyMotion)!.pathProgress).toBeCloseTo(
      (60 * getSpeedBurstMultiplier(BURST_CONFIG, 1) * 0.1) / PATH_LENGTH
    );

    // A window in the past: back to base speed (speed / pathLength).
    entity = enemyActions(testWorld).spawnEnemy(makeEnemy(2));
    entity.add(SpeedBurst({ ...burstData, steps: 1, burstUntil: -1 }));
    runEnemyMovementSystem(testWorld, 0.1, 0, opts);
    expect(entity.get(EnemyMotion)!.pathProgress).toBeCloseTo(
      (60 * 0.1) / PATH_LENGTH
    );
  });

  it("does not fire while the enemy's progress is frozen", () => {
    const entity = spawnWithBurst();

    // Cover one step so a window is in flight, then stop moving (freeze):
    // the movement pass skips the frozen enemy, so its distance never grows.
    runEnemyMovementSystem(testWorld, 0.1, 0, opts); // 6 units covered
    runSpeedBurstSystem(testWorld, { simulationTimeSeconds: 0.1 });
    expect(entity.get(SpeedBurst)!.steps).toBe(1);
    const frozenUntil = entity.get(SpeedBurst)!.burstUntil;

    // Time advances but the enemy never moves: the distance is constant, so
    // no new step is crossed — the tier holds and the window is not refreshed.
    runSpeedBurstSystem(testWorld, { simulationTimeSeconds: 5 });
    expect(entity.get(SpeedBurst)!.steps).toBe(1);
    expect(entity.get(SpeedBurst)!.burstUntil).toBe(frozenUntil);
  });

  it("drops the ability when the enemy reaches the path end", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: 1 })
    );
    entity.add(SpeedBurst({ ...burstData }));

    runSpeedBurstSystem(testWorld, { simulationTimeSeconds: 0 });
    expect(entity.has(SpeedBurst)).toBe(false);
  });

  it("drops the ability when the enemy dies", () => {
    const entity = spawnWithBurst();
    entity.get(EnemyState)!.health = 0;

    runSpeedBurstSystem(testWorld, { simulationTimeSeconds: 0 });
    expect(entity.has(SpeedBurst)).toBe(false);
  });
});

describe("getSpeedBurstMultiplier", () => {
  it("compounds per step and caps at maxMultiplier", () => {
    expect(getSpeedBurstMultiplier(BURST_CONFIG, 0)).toBe(1);
    expect(getSpeedBurstMultiplier(BURST_CONFIG, 1)).toBe(1.5);
    expect(getSpeedBurstMultiplier(BURST_CONFIG, 2)).toBeCloseTo(1.5 * 1.15);
    expect(getSpeedBurstMultiplier(BURST_CONFIG, 4)).toBeCloseTo(
      1.5 * 1.15 ** 3
    );
    // Step 5 would exceed the cap (1.5 * 1.15^4 ~ 2.62), so it clamps.
    expect(getSpeedBurstMultiplier(BURST_CONFIG, 5)).toBe(2.5);
    expect(getSpeedBurstMultiplier(BURST_CONFIG, 50)).toBe(2.5);
  });
});
