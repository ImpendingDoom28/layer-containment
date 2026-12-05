import { describe, expect, it, beforeEach } from "vitest";

import { runPhaseSystem } from "./phaseSystem";
import { enemyActions } from "../actions/enemyActions";
import { EnemyPhase } from "../traits/phase";
import { testWorld } from "../world";
import type { Enemy } from "../../../core/types/game";

// The design-doc Phantom tuning: 3 s solid, 2 s phased, 1.5× phase speed.
const phaseConfig = {
  solidSeconds: 3,
  phaseSeconds: 2,
  phaseSpeedMultiplier: 1.5,
};

const makePhantom = (id: number, overrides: Partial<Enemy> = {}): Enemy => ({
  id,
  type: "phantom",
  name: "P",
  health: 70,
  maxHealth: 70,
  speed: 1.6,
  reward: 16,
  color: "#a855f7",
  size: 0.35,
  healthLoss: 2,
  pathProgress: 0,
  pathIndex: 0,
  x: 0,
  z: 0,
  upgrades: [],
  phase: phaseConfig,
  ...overrides,
});

describe("phaseSystem", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
  });

  it("establishes the baseline on the first pass without flipping", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));

    // No flip on spawn: the cycle starts solid and the first transition is
    // `solidSeconds` after the spawn frame.
    runPhaseSystem(testWorld, 0);

    const phase = entity.get(EnemyPhase);
    expect(phase).toEqual({ isPhased: false, nextTransitionAt: 3 });

    // A mid-game spawn baselines from its spawn time, not zero.
    const late = enemyActions(testWorld).spawnEnemy(makePhantom(2));
    runPhaseSystem(testWorld, 40);
    expect(late.get(EnemyPhase)).toEqual({
      isPhased: false,
      nextTransitionAt: 43,
    });
  });

  it("is a no-op before the first transition", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));
    runPhaseSystem(testWorld, 0);

    runPhaseSystem(testWorld, 2.99);

    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: false,
      nextTransitionAt: 3,
    });
  });

  it("flips solid → phased exactly at the solid-window end", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));
    runPhaseSystem(testWorld, 0);

    runPhaseSystem(testWorld, 3);

    // Phased from t=3; the next flip (back to solid) is 2 s later.
    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: true,
      nextTransitionAt: 5,
    });
  });

  it("flips phased → solid at the phase-window end", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));
    runPhaseSystem(testWorld, 0);
    runPhaseSystem(testWorld, 3);

    runPhaseSystem(testWorld, 5);

    // Back to solid at t=5; the next flip is a full cycle later.
    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: false,
      nextTransitionAt: 8,
    });
  });

  it("repeats the cycle", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));
    runPhaseSystem(testWorld, 0);
    runPhaseSystem(testWorld, 5); // solid → back to solid
    runPhaseSystem(testWorld, 8); // into the second phase window

    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: true,
      nextTransitionAt: 10,
    });
  });

  it("skips ahead in whole windows on a large dt", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));
    runPhaseSystem(testWorld, 0);

    // A tab-hidden gap of 12.5 s lands mid-solid window (solid 10-13, phase
    // 13-15): 12.5 s = two full cycles (10 s) plus 2.5 s into the third,
    // ending solid, with the next flip at the 13 s mark.
    runPhaseSystem(testWorld, 12.5);

    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: false,
      nextTransitionAt: 13,
    });
  });

  it("does not undercount a reached deadline by float rounding", () => {
    // 32.3 - 7.3 is 24.999999999999996 in binary, so a naive
    // floor(remaining / cycle) yields four whole cycles instead of five and
    // leaves a reached deadline (32.3) behind — the phantom would read as
    // vulnerable while it is in its phase window.
    const entity = enemyActions(testWorld).spawnEnemy(makePhantom(1));
    // Solid with a deadline at 7.3 — exactly 5 s (one cycle) below 32.3, the
    // float-precision trap the test guards (the cycle is state-neutral, so the
    // true state at 32.3 is determined by where 32.3 falls in the window).
    entity.set(EnemyPhase, { isPhased: false, nextTransitionAt: 7.3 });

    runPhaseSystem(testWorld, 32.3);

    // 32.3 sits in the phase window [32.3, 34.3): phased, next flip at 34.3.
    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: true,
      nextTransitionAt: 34.3,
    });
  });

  it("leaves non-phased enemies without the trait alone", () => {
    const plain = enemyActions(testWorld).spawnEnemy({
      ...makePhantom(1),
      type: "basic",
      phase: undefined,
    });

    expect(() => runPhaseSystem(testWorld, 10)).not.toThrow();
    expect(plain.has(EnemyPhase)).toBe(false);
  });
});
