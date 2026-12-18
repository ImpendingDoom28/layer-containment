import { beforeEach, describe, expect, it } from "vitest";

import { runEnemyMovementSystem } from "./enemyMovementSystem";
import { runSpeedRampSystem } from "./speedRampSystem";
import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import { PathSwap } from "../traits/pathSwap";
import {
  SpeedRamp,
  getSpeedRampMultiplier,
  type SpeedRampData,
} from "../traits/speedRamp";
import { testWorld } from "../world";
import type { Enemy, PathWaypoint } from "../../../core/types/game";

// A single straight path, 100 world units long (one step is 5 units of
// ground at the level's tileSize of 1, so the enemy crosses 20 ramp steps
// before reaching the end).
const path: PathWaypoint[][] = [
  [
    { x: 0, y: 0, z: 0 },
    { x: 100, y: 0, z: 0 },
  ],
];
const PATH_LENGTH = 100;

const RAMP_CONFIG = {
  tilesPerStep: 5,
  baseMultiplier: 1.5,
  multiplierGrowth: 1.15,
  maxMultiplier: 2.5,
};
const rampData: SpeedRampData = {
  config: RAMP_CONFIG,
  steps: 0,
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
    run: 1,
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
    waters: [],
    canyons: [],
    blockage: null,
    projectiles: [],
    quests: [],
  });

const opts = { onEnemyReachEnd: null, canFinish: true };

/**
 * One pipeline frame: the speed-ramp system advances the tier from last
 * frame's accumulated distance, then movement advances (applying the current
 * tier's multiplier and accumulating the distance it covers). Mirrors
 * `runSimulationPipeline`'s order.
 */
const tick = (delta: number): void => {
  runSpeedRampSystem(testWorld);
  runEnemyMovementSystem(testWorld, delta, 0, opts);
};

/**
 * Spawns an enemy with the ability, seeded at a covered distance (the
 * accumulator the movement system maintains — tests that need a specific
 * starting position set it here rather than only `pathProgress`).
 */
const spawnWithRamp = (coveredDistance = 0) => {
  const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
  // `entity.get` returns a copy, so the seed must go through `set` (a direct
  // field assignment on the returned record would be silently dropped).
  entity.set(EnemyMotion, { speedRampDistance: coveredDistance });
  entity.add(SpeedRamp({ ...rampData }));
  return entity;
};

describe("speedRampSystem", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    spawnLevel();
  });

  it("raises the tier permanently at each 5-tile step", () => {
    const entity = spawnWithRamp();
    expect(entity.get(SpeedRamp)!.steps).toBe(0);

    // First frame: nothing covered yet, so no step fires.
    tick(0.1);
    expect(entity.get(SpeedRamp)!.steps).toBe(0);

    // The enemy has covered 0.06 * 100 = 6 units (one 5-tile step): the
    // tier rises to 1 — permanently (no window to expire).
    tick(0.1);
    expect(entity.get(SpeedRamp)!.steps).toBe(1);

    // The next frame it has covered more than a full step, so the catch-up
    // loop advances the tier by every step it covered.
    tick(0.1);
    expect(entity.get(SpeedRamp)!.steps).toBeGreaterThanOrEqual(2);
  });

  it("keeps the speed raised after the step fires (no decay)", () => {
    // A tier-1 enemy keeps running at the tier multiplier forever (there is
    // no window): the progress advance per frame is speed * multiplier /
    // pathLength, on every frame, indefinitely.
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    entity.add(SpeedRamp({ ...rampData, steps: 1 }));

    const progressAfter = (delta: number): number => {
      const before = entity.get(EnemyMotion)!.pathProgress;
      runEnemyMovementSystem(testWorld, delta, 0, opts);
      return entity.get(EnemyMotion)!.pathProgress - before;
    };

    const expected =
      (60 * getSpeedRampMultiplier(RAMP_CONFIG, 1) * 0.1) / PATH_LENGTH;
    expect(progressAfter(0.1)).toBeCloseTo(expected);
    expect(progressAfter(0.1)).toBeCloseTo(expected);
    expect(progressAfter(0.1)).toBeCloseTo(expected);
  });

  it("does not advance the tier while the enemy's progress is frozen", () => {
    // A pending cross (the jump fires at t = 5): the movement pass skips the
    // frozen enemy, so its distance never grows and no threshold is crossed.
    // Seeded below the first threshold (0 units), so the ramp system does not
    // fire a step before the freeze either.
    const entity = spawnWithRamp(0);
    entity.add(
      PathSwap({
        swaps: [],
        nextSwap: 0,
        telegraphReadyAt: 5,
        lastCrossAt: 0,
      })
    );

    runSpeedRampSystem(testWorld);
    runEnemyMovementSystem(testWorld, 0.1, 1, opts);
    expect(entity.get(SpeedRamp)!.steps).toBe(0);

    // The telegraph elapses (t = 6 > 5): the movement pass resumes and the
    // pending step fires on the next system pass. Resumed movement covers
    // the distance needed for one step (speed 60 * delta 0.1 = 6 units > the
    // 5-unit threshold).
    runEnemyMovementSystem(testWorld, 0.1, 6, opts);
    runSpeedRampSystem(testWorld);
    expect(entity.get(SpeedRamp)!.steps).toBe(1);
  });

  it("drops the ability when the enemy reaches the path end", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: 1 })
    );
    entity.add(SpeedRamp({ ...rampData }));

    runSpeedRampSystem(testWorld);
    expect(entity.has(SpeedRamp)).toBe(false);
  });

  it("drops the ability when the enemy dies", () => {
    const entity = spawnWithRamp();
    entity.get(EnemyState)!.health = 0;

    runSpeedRampSystem(testWorld);
    expect(entity.has(SpeedRamp)).toBe(false);
  });
});

describe("getSpeedRampMultiplier", () => {
  it("compounds per step and caps at maxMultiplier", () => {
    expect(getSpeedRampMultiplier(RAMP_CONFIG, 0)).toBe(1);
    expect(getSpeedRampMultiplier(RAMP_CONFIG, 1)).toBe(1.5);
    expect(getSpeedRampMultiplier(RAMP_CONFIG, 2)).toBeCloseTo(1.5 * 1.15);
    expect(getSpeedRampMultiplier(RAMP_CONFIG, 4)).toBeCloseTo(
      1.5 * 1.15 ** 3
    );
    // Step 5 would exceed the cap (1.5 * 1.15^4 ~ 2.62), so it clamps.
    expect(getSpeedRampMultiplier(RAMP_CONFIG, 5)).toBe(2.5);
    expect(getSpeedRampMultiplier(RAMP_CONFIG, 50)).toBe(2.5);
  });
});
