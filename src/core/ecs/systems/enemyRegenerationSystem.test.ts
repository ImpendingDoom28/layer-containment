import { describe, expect, it, beforeEach } from "vitest";

import { runEnemyRegenerationSystem } from "./enemyRegenerationSystem";
import { enemyActions } from "../actions/enemyActions";
import { EnemyState } from "../traits/enemy";
import { EnemyRegeneration } from "../traits/regeneration";
import { testWorld } from "../world";
import type { Enemy } from "../../../core/types/game";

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

describe("enemyRegenerationSystem", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
  });

  it("heals the flat HP/s rate continuously", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenFlat: 7.5 })
    );

    // First pass establishes the baseline.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(57.5);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(1);

    runEnemyRegenerationSystem(testWorld, 2.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(68.75);
  });

  it("heals a flat amount regardless of max health", () => {
    // The heal is flat HP/s, not a percent of max health.
    const tank = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, maxHealth: 200, regenFlat: 7.5 })
    );
    runEnemyRegenerationSystem(testWorld, 0);
    runEnemyRegenerationSystem(testWorld, 1);
    expect(tank.get(EnemyState)!.health).toBeCloseTo(57.5);
  });

  it("heals continuously across a long delayed frame", () => {
    // A stalled frame heals proportional to the elapsed time.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenFlat: 7.5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    // 5s elapsed heals 37.5.
    runEnemyRegenerationSystem(testWorld, 5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(87.5);
  });

  it("caps the heal at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 99, regenFlat: 7.5 })
    );

    // First pass establishes the baseline.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(99);

    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });

  it("does not bank healing while the enemy sits at full health", () => {
    // The baseline must advance even at full health, or the next injury heals
    // all the idle time in one burst.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 100, maxHealth: 100, regenFlat: 7.5 })
    );

    // Baseline established at 0.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(0);

    // The baseline keeps advancing while idling at full health.
    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(10);

    // Heals only the elapsed time since the injury (0.1s -> 0.75).
    enemyActions(testWorld).damageEnemy(1, 20);
    runEnemyRegenerationSystem(testWorld, 10.1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(80.75);
  });

  it("does not heal a mid-simulation spawn for time before it spawned", () => {
    // The first pass must only establish the baseline.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenFlat: 7.5 })
    );

    runEnemyRegenerationSystem(testWorld, 30);

    expect(entity.get(EnemyState)!.health).toBe(50);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(30);

    runEnemyRegenerationSystem(testWorld, 31);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(57.5);
  });

  it("is a no-op for an enemy without the regeneration trait", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    expect(entity.has(EnemyRegeneration)).toBe(false);

    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });

  it("ignores a nonpositive rate", () => {
    // A negative regenFlat must never subtract health.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 80, regenFlat: -5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(80);

    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBe(80);
  });
});
