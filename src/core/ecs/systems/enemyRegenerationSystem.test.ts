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

  it("applies regeneration as discrete ticks capped at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regeneration: 10 })
    );

    // t=0: first pass only establishes the regen baseline (lastRegenTick
    // -1 -> 0), no heal.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=0.15: 0.15s elapsed >= 0.1 tick interval -> heal 10 * 0.15 = 1.5.
    runEnemyRegenerationSystem(testWorld, 0.15);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(51.5);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(0.15);

    // t=0.24: only 0.09s since last tick -> no heal yet.
    runEnemyRegenerationSystem(testWorld, 0.24);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(51.5);
  });

  it("caps regeneration at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 99, regeneration: 10 })
    );

    // First pass establishes the baseline at t=0.15 (no heal yet).
    runEnemyRegenerationSystem(testWorld, 0.15);
    expect(entity.get(EnemyState)!.health).toBe(99);

    // Second pass: 0.15s elapsed -> heal 1.5, capped at max health 100.
    runEnemyRegenerationSystem(testWorld, 0.3);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });

  it("does not bank healing while the enemy sits at full health", () => {
    // A full-health enemy's regen is skipped every frame, so the baseline
    // must still advance — otherwise the next injury heals for all the
    // idle time in one burst (the stacking bug).
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 100, maxHealth: 100, regeneration: 10 })
    );

    // t=0: baseline established at 0 (full health, no heal).
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(0);

    // The enemy idles at full health for 5s: the baseline keeps advancing
    // with it (the heal is gated on `health < maxHealth`, not the baseline).
    runEnemyRegenerationSystem(testWorld, 5);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(5);

    // t=5.15: injured down to 80, then healed — 10 * 0.15 = 1.5, NOT the
    // 5s of banking the stale baseline would have credited.
    enemyActions(testWorld).damageEnemy(1, 20);
    runEnemyRegenerationSystem(testWorld, 5.15);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(81.5);
  });

  it("does not heal a mid-simulation spawn for time before it spawned", () => {
    // Simulation time is already at 30s when this injured regenerating
    // enemy spawns. The first system pass must only establish the
    // baseline — healing 10/s for 30s would instantly max its health.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regeneration: 10 })
    );

    runEnemyRegenerationSystem(testWorld, 30);

    expect(entity.get(EnemyState)!.health).toBe(50);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(30);

    // Subsequent ticks heal normally: 30.15 -> 0.15s elapsed, heal 1.5.
    runEnemyRegenerationSystem(testWorld, 30.15);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(51.5);
  });

  it("is a no-op for an enemy without the regeneration trait", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    expect(entity.has(EnemyRegeneration)).toBe(false);

    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });
});
