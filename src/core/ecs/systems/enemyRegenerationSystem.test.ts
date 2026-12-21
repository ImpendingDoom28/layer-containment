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

  it("heals a percent of max health plus flat HP every second", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.05, regenFlat: 2.5 })
    );

    // t=0: first pass only establishes the regen baseline (lastRegenTick
    // -1 -> 0), no heal.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=1.0: 1s elapsed -> heal 5% of 100 max health (5) + 2.5 flat = 7.5.
    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(57.5);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(1);

    // t=2.5: another 1.5s -> heal 7.5 + 3.75 = 11.25 more.
    runEnemyRegenerationSystem(testWorld, 2.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(68.75);
  });

  it("heals the flat rate when only regenFlat is set", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenFlat: 5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=2.0: 5 HP/s * 2.0s = 10.
    runEnemyRegenerationSystem(testWorld, 2);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(60);
  });

  it("heals the percent rate when only regenPercent is set", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.1 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=3.0: 10% of 100 max health per second * 3s = 30.
    runEnemyRegenerationSystem(testWorld, 3);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(80);
  });

  it("heals continuously across a long delayed frame", () => {
    // A stalled frame spans several seconds: the heal is proportional to the
    // elapsed time, so a 5s gap heals 5s worth in one pass.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.05, regenFlat: 2.5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    // 5s elapsed: 5 * (5% of 100 + 2.5) = 5 * 7.5 = 37.5.
    runEnemyRegenerationSystem(testWorld, 5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(87.5);
  });

  it("caps the heal at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 99, regenPercent: 0.05, regenFlat: 2.5 })
    );

    // First pass establishes the baseline at t=0 (no heal yet).
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(99);

    // Second pass: 1s elapsed -> heal 7.5, capped at max health 100.
    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });

  it("scales the percent heal with the enemy's max health", () => {
    // The percent is of max health, not of the current health: a tanky
    // enemy heals the same absolute amount as a basic one at the same tier.
    const tank = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, {
        health: 100,
        maxHealth: 200,
        regenPercent: 0.05,
        regenFlat: 2.5,
      })
    );
    runEnemyRegenerationSystem(testWorld, 0);
    // 2s: 2 * (10 + 2.5) = 25.
    runEnemyRegenerationSystem(testWorld, 2);
    expect(tank.get(EnemyState)!.health).toBeCloseTo(125);
  });

  it("does not bank healing while the enemy sits at full health", () => {
    // A full-health enemy's regen is skipped every frame, so the baseline
    // must still advance — otherwise the next injury heals for all the
    // idle time in one burst (the stacking bug).
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 100, maxHealth: 100, regenPercent: 0.05, regenFlat: 2.5 })
    );

    // t=0: baseline established at 0 (full health, no heal).
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(0);

    // The enemy idles at full health for 10s: the baseline keeps advancing
    // with it (the heal is gated on `health < maxHealth`, not the baseline).
    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(10);

    // Injured down to 80 right after a baseline: the next pass heals only
    // the elapsed time since the injury (0.1s -> 0.75), not the 10s of
    // banking the stale baseline would have credited.
    enemyActions(testWorld).damageEnemy(1, 20);
    runEnemyRegenerationSystem(testWorld, 10.1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(80.75);
  });

  it("does not heal a mid-simulation spawn for time before it spawned", () => {
    // Simulation time is already at 30s when this injured regenerating
    // enemy spawns. The first system pass must only establish the
    // baseline — healing 7.5/s for 30s would max its health out.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.05, regenFlat: 2.5 })
    );

    runEnemyRegenerationSystem(testWorld, 30);

    expect(entity.get(EnemyState)!.health).toBe(50);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(30);

    // Subsequent heals scale with the elapsed time: 31 -> 1s, heal 7.5.
    runEnemyRegenerationSystem(testWorld, 31);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(57.5);
  });

  it("is a no-op for an enemy without the regeneration trait", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    expect(entity.has(EnemyRegeneration)).toBe(false);

    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });

  it("ignores a nonpositive rate independently of the other", () => {
    // A level config can carry a negative regenPercent with a positive
    // regenFlat. The flat rate must still heal, and the negative percent must
    // never subtract health (each source is normalized independently).
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 80, regenPercent: -0.1, regenFlat: 5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(80);

    // t=1: only the flat rate contributes — 5 HP, not 5 - 10 = -5.
    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(85);
  });
});
