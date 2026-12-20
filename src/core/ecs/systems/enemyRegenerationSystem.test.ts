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

  it("heals a percent of max health every interval, capped at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.05, regenInterval: 2.5 })
    );

    // t=0: first pass only establishes the regen baseline (lastRegenTick
    // -1 -> 0), no heal.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=2.4: only 2.4s since the baseline < 2.5 interval -> no heal yet.
    runEnemyRegenerationSystem(testWorld, 2.4);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=2.5: 2.5s elapsed >= interval -> heal 5% of 100 max health = 5.
    runEnemyRegenerationSystem(testWorld, 2.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(55);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(2.5);

    // t=5.0: the next pulse heals another 5.
    runEnemyRegenerationSystem(testWorld, 5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(60);
  });

  it("heals the flat HP/s rate continuously on top of the pulse", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, {
        health: 50,
        regenPercent: 0.05,
        regenInterval: 2.5,
        regenFlat: 2.5,
      })
    );

    // t=0: both baselines established, no heal.
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=1.0: no pulse yet (interval 2.5), but the flat rate heals 2.5 * 1.0.
    runEnemyRegenerationSystem(testWorld, 1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(52.5);

    // t=2.5: the pulse lands (5) on top of the flat rate's extra 1.5s (3.75).
    runEnemyRegenerationSystem(testWorld, 2.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(61.25);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(2.5);
    expect(entity.get(EnemyRegeneration)!.lastFlatRegenTick).toBeCloseTo(2.5);
  });

  it("heals the flat rate without a percent pulse when only regenFlat is set", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenFlat: 5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(50);

    // t=2.0: 5 HP/s * 2.0s = 10, no pulse.
    runEnemyRegenerationSystem(testWorld, 2);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(60);
  });

  it("applies one pulse per elapsed whole interval on a delayed pass", () => {
    // A stalled frame can span several intervals: the system must heal one
    // pulse per elapsed whole interval and keep the fractional remainder on
    // the baseline (consuming the whole elapsed period would drop pulses).
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.05, regenInterval: 2.5 })
    );

    runEnemyRegenerationSystem(testWorld, 0);
    // 6.3s elapsed = 2 whole intervals (5s) + 1.3s remainder: heal 2 * 5 = 10,
    // baseline advances to 5 (not 6.3), so the next pulse lands at 7.5.
    runEnemyRegenerationSystem(testWorld, 6.3);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(60);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(5);

    runEnemyRegenerationSystem(testWorld, 7.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(65);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(7.5);
  });

  it("caps the heal at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 99, regenPercent: 0.05, regenInterval: 2.5 })
    );

    // First pass establishes the baseline at t=0 (no heal yet).
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyState)!.health).toBe(99);

    // Second pass: 2.5s elapsed -> heal 5, capped at max health 100.
    runEnemyRegenerationSystem(testWorld, 2.5);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });

  it("scales the heal with the enemy's max health", () => {
    // The percent is of max health, not of the current health: a tanky
    // enemy heals the same absolute amount as a basic one at the same tier.
    const tank = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, {
        health: 100,
        maxHealth: 200,
        regenPercent: 0.05,
        regenInterval: 2.5,
      })
    );
    runEnemyRegenerationSystem(testWorld, 0);
    runEnemyRegenerationSystem(testWorld, 2.5);
    expect(tank.get(EnemyState)!.health).toBeCloseTo(110);
  });

  it("does not bank healing while the enemy sits at full health", () => {
    // A full-health enemy's regen is skipped every frame, so the baseline
    // must still advance — otherwise the next injury heals for all the
    // idle time in one burst (the stacking bug).
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 100, maxHealth: 100, regenPercent: 0.05, regenInterval: 2.5 })
    );

    // t=0: baseline established at 0 (full health, no heal).
    runEnemyRegenerationSystem(testWorld, 0);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(0);

    // The enemy idles at full health for 10s: the baseline keeps advancing
    // with it (the heal is gated on `health < maxHealth`, not the baseline).
    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(10);

    // Injured down to 80 right after a baseline: the next pulse lands at the
    // next interval boundary (t=12.5), healing one pulse worth (5) — NOT the
    // 10s of banking the stale baseline would have credited, and not a heal
    // 0.1s after the injury either (the pulse period is the tier's interval).
    enemyActions(testWorld).damageEnemy(1, 20);
    runEnemyRegenerationSystem(testWorld, 10.1);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(80);
    runEnemyRegenerationSystem(testWorld, 12.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(85);
  });

  it("does not heal a mid-simulation spawn for time before it spawned", () => {
    // Simulation time is already at 30s when this injured regenerating
    // enemy spawns. The first system pass must only establish the
    // baseline — healing 5% per 2.5s for 30s would max its health out.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regenPercent: 0.05, regenInterval: 2.5 })
    );

    runEnemyRegenerationSystem(testWorld, 30);

    expect(entity.get(EnemyState)!.health).toBe(50);
    expect(entity.get(EnemyRegeneration)!.lastRegenTick).toBeCloseTo(30);

    // Subsequent pulses heal normally: 32.5 -> 2.5s elapsed, heal 5.
    runEnemyRegenerationSystem(testWorld, 32.5);
    expect(entity.get(EnemyState)!.health).toBeCloseTo(55);
  });

  it("is a no-op for an enemy without the regeneration trait", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    expect(entity.has(EnemyRegeneration)).toBe(false);

    runEnemyRegenerationSystem(testWorld, 10);
    expect(entity.get(EnemyState)!.health).toBe(100);
  });
});
