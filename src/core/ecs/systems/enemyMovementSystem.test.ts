import { describe, expect, it, beforeEach, vi } from "vitest";
import type { Entity } from "koota";

import { runEnemyMovementSystem } from "./enemyMovementSystem";
import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { getEnemySnapshots } from "../selectors/enemySnapshots";
import { EnemyMotion, EnemyState } from "../traits/enemy";
import { EnemyPhase } from "../traits/phase";
import { EnemySlow } from "../traits/slow";
import { PathSwap } from "../traits/pathSwap";
import { Position } from "../traits/position";
import { FacingDirection } from "../traits/facing";
import { spawnEffectRequest } from "../traits/effect";
import { testWorld } from "../world";
import type { Enemy, PathWaypoint } from "../../../core/types/game";

/** Straight path from the origin along +X, 10 units long. */
const path: PathWaypoint[][] = [
  [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 0, z: 0 },
  ],
];

/**
 * Publishes a level entity on `testWorld` (replacing any previous one): the
 * movement system reads its paths and the planet radius from the entity, so a
 * test with a custom path re-spawns the level rather than passing the path
 * in as an option.
 */
const spawnLevel = (pathWaypoints: PathWaypoint[][], radius = 50): void =>
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize: 10,
    radius,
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

type TestOptions = {
  onEnemyReachEnd: ((enemyId: number) => void) | null;
};

const defaultOptions = (): TestOptions => ({
  onEnemyReachEnd: vi.fn(),
});

/** Entity helpers: all traits are always present on spawned enemies. */
const stateOf = (entity: Entity) => entity.get(EnemyState)!;
const motionOf = (entity: Entity) => entity.get(EnemyMotion)!;
const positionOf = (entity: Entity) => entity.get(Position)!;
const facingOf = (entity: Entity) => entity.get(FacingDirection)!;

/** Counts end-of-path spawn-effect requests currently in the world. */
const countEndRequests = () =>
  testWorld
    .query(spawnEffectRequest)
    .filter((entity) => entity.get(spawnEffectRequest)?.type === "end").length;

describe("enemyMovementSystem", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    for (const entity of [...testWorld.query(spawnEffectRequest)])
      entity.destroy();
    spawnLevel(path);
  });

  const run = (
    delta: number,
    effectiveTime: number,
    options = defaultOptions()
  ) => runEnemyMovementSystem(testWorld, delta, effectiveTime, options);

  it("advances an enemy along the path and writes hot motion", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // speed 10 on the 10-unit path, delta 0.2 -> 2 world units of travel,
    // which is 0.2 of the path's fraction
    run(0.2, 0);

    const motion = motionOf(entity);
    const pos = positionOf(entity);
    expect(motion.pathProgress).toBeCloseTo(0.2);
    expect(pos.x).toBeCloseTo(2);
    expect(pos.z).toBeCloseTo(0);

    // The cold state is untouched by per-frame movement.
    const state = stateOf(entity);
    expect(state.health).toBe(100);
    expect(entity.has(EnemySlow)).toBe(false);
  });

  it("moves a slowed enemy at the slowed speed", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    entity.add(EnemySlow({ multiplier: 0.5, until: 100 }));

    // effective speed = 10 * 0.5 = 5 -> 1 world unit of travel -> progress 0.1
    run(0.2, 0);

    expect(motionOf(entity).pathProgress).toBeCloseTo(0.1);
    expect(positionOf(entity).x).toBeCloseTo(1);
  });

  const phantom = (id: number, overrides: Partial<Enemy> = {}): Enemy => ({
    ...makeEnemy(id, { type: "phantom", speed: 1.6, ...overrides }),
    phase: { solidSeconds: 3, phaseSeconds: 2, phaseSpeedMultiplier: 1.5 },
  });

  it("moves a phased phantom at the phase-multiplied speed", () => {
    const entity = enemyActions(testWorld).spawnEnemy(phantom(1));
    entity.set(EnemyPhase, { isPhased: true, nextTransitionAt: 100 });

    // effective speed = 1.6 * 1.5 = 2.4 -> 0.48 world units of travel.
    run(0.2, 4);

    expect(positionOf(entity).x).toBeCloseTo(0.48, 5);
  });

  it("composes slow and phase multipliers", () => {
    const entity = enemyActions(testWorld).spawnEnemy(phantom(1));
    entity.add(EnemySlow({ multiplier: 0.5, until: 100 }));
    entity.set(EnemyPhase, { isPhased: true, nextTransitionAt: 100 });

    // effective speed = 1.6 * 0.5 * 1.5 = 1.2 -> 0.24 world units.
    run(0.2, 4);

    expect(positionOf(entity).x).toBeCloseTo(0.24, 5);
  });

  it("moves a solid phantom at its base speed (no multiplier)", () => {
    const entity = enemyActions(testWorld).spawnEnemy(phantom(1));
    entity.set(EnemyPhase, { isPhased: false, nextTransitionAt: 100 });

    // effective speed = 1.6 -> 0.32 world units of travel.
    run(0.2, 1);

    expect(positionOf(entity).x).toBeCloseTo(0.32, 5);
  });

  it("moves at the same world-space speed on a longer path", () => {
    // 40-unit path: speed 10, delta 0.2 -> still 2 world units of travel,
    // but only 0.05 of the path's fraction (the old divisor-based math
    // moved 2x as far in world space on this path).
    const longPath: PathWaypoint[][] = [
      [
        { x: 0, y: 0, z: 0 },
        { x: 40, y: 0, z: 0 },
      ],
    ];
    spawnLevel(longPath);
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    run(0.2, 0);

    expect(motionOf(entity).pathProgress).toBeCloseTo(0.05);
    expect(positionOf(entity).x).toBeCloseTo(2);
  });

  it("moves at full speed when the slow has expired, without clearing the state", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    entity.add(EnemySlow({ multiplier: 0.5, until: 0.1 }));

    // effectiveTime 0.2 > until 0.1 -> the slow no longer applies.
    run(0.2, 0.2);

    // The movement system only reads the slow state; removing expired slows
    // is the ApplySlowSystem's job. It moves at full speed this frame.
    expect(entity.get(EnemySlow)).toEqual({ multiplier: 0.5, until: 0.1 });
    // The enemy still moved this frame, at full speed.
    expect(motionOf(entity).pathProgress).toBeCloseTo(0.2);
  });

  it("does not write the cold trait for a healthy, unslowed, non-regenerating enemy", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    let coldEvents = 0;
    const unsubscribe = testWorld.onChange(EnemyState, () => {
      coldEvents++;
    });

    run(0.2, 0.5);

    unsubscribe();
    expect(coldEvents).toBe(0);
    // Motion was still advanced.
    expect(motionOf(entity).pathProgress).toBeCloseTo(0.2);
  });

  it("clamps motion at the path end and fires the end callbacks exactly once", () => {
    const options = defaultOptions();
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: 0.98, x: 9.8 })
    );

    // Frame 1: 0.98 + 0.1 = 1.08 >= 0.99 -> reached end.
    run(0.2, 0, options);

    const motion = motionOf(entity);
    const pos = positionOf(entity);
    expect(motion.pathProgress).toBeGreaterThanOrEqual(1);
    expect(pos.x).toBe(10);
    expect(pos.z).toBe(0);
    expect(options.onEnemyReachEnd).toHaveBeenCalledTimes(1);
    expect(options.onEnemyReachEnd).toHaveBeenCalledWith(1);
    expect(countEndRequests()).toBe(1);

    // Frame 2 (entity still alive, no removal in this test):
    // the one-shot guard prevents re-firing.
    run(0.2, 0.2, options);
    expect(options.onEnemyReachEnd).toHaveBeenCalledTimes(1);
    expect(countEndRequests()).toBe(1);
  });

  it("settles reached-end removal after the pass so destruction is safe", () => {
    const options = defaultOptions();
    const removalSpy = vi.fn((id: number) => {
      // Removal (entity destruction) happens from within the callback.
      enemyActions(testWorld).removeEnemy(id, true);
    });
    options.onEnemyReachEnd = removalSpy;

    enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: 0.98, x: 9.8 })
    );

    expect(() => run(0.2, 0, options)).not.toThrow();

    expect(getEnemySnapshots(testWorld)).toHaveLength(0);
    expect(removalSpy).toHaveBeenCalledTimes(1);

    // Subsequent frames are no-ops (no enemies left).
    expect(() => run(0.2, 0.2, options)).not.toThrow();
  });

  it("skips dead enemies", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 0 })
    );
    const progressBefore = motionOf(entity).pathProgress;

    run(0.2, 0);

    expect(motionOf(entity).pathProgress).toBe(progressBefore);
  });

  it("applies regeneration as discrete ticks capped at max health", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regeneration: 10, pathProgress: 0, x: 0 })
    );

    // t=0: first pass only establishes the regen baseline (lastRegenTick
    // -1 -> 0), no heal.
    run(0.2, 0);
    expect(stateOf(entity).health).toBe(50);

    // t=0.15: 0.15s elapsed >= 0.1 tick interval -> heal 10 * 0.15 = 1.5.
    run(0.2, 0.15);
    expect(stateOf(entity).health).toBeCloseTo(51.5);
    expect(motionOf(entity).lastRegenTick).toBeCloseTo(0.15);

    // t=0.24: only 0.09s since last tick -> no heal yet.
    run(0.01, 0.24);
    expect(stateOf(entity).health).toBeCloseTo(51.5);
  });

  it("caps regeneration at max health", () => {
    enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 99, regeneration: 10 })
    );

    // First pass establishes the baseline at t=0.15 (no heal yet).
    run(0.2, 0.15);
    expect(getEnemySnapshots(testWorld)[0]?.health).toBe(99);

    // Second pass: 0.15s elapsed -> heal 1.5, capped at max health 100.
    run(0.2, 0.3);
    expect(getEnemySnapshots(testWorld)[0]?.health).toBe(100);
  });

  it("does not bank healing while the enemy sits at full health", () => {
    // A full-health enemy's regen is skipped every frame, so the baseline
    // must still advance — otherwise the next injury heals for all the
    // idle time in one burst (the stacking bug).
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 100, maxHealth: 100, regeneration: 10 })
    );

    // t=0: baseline established at 0 (full health, no heal).
    run(0.2, 0);
    expect(motionOf(entity).lastRegenTick).toBeCloseTo(0);

    // The enemy idles at full health for 5s: the baseline keeps advancing
    // with it (the regen block is gated on `health < maxHealth`).
    run(0.2, 5);
    expect(motionOf(entity).lastRegenTick).toBeCloseTo(5);

    // t=5.15: injured down to 80, then healed — 10 * 0.15 = 1.5, NOT the
    // 5s of banking the stale baseline would have credited.
    enemyActions(testWorld).damageEnemy(1, 20);
    run(0.2, 5.15);
    expect(stateOf(entity).health).toBeCloseTo(81.5);
  });

  it("does not heal a mid-simulation spawn for time before it spawned", () => {
    // Simulation time is already at 30s when this injured regenerating
    // enemy spawns. The first movement pass must only establish the
    // baseline — healing 10/s for 30s would instantly max its health.
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regeneration: 10 })
    );

    run(0.2, 30);

    expect(stateOf(entity).health).toBe(50);
    expect(motionOf(entity).lastRegenTick).toBeCloseTo(30);

    // Subsequent ticks heal normally: 30.15 -> 0.15s elapsed, heal 1.5.
    run(0.2, 30.15);
    expect(stateOf(entity).health).toBeCloseTo(51.5);
  });

  it("keeps the facing aligned to the direction of travel", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // The straight +X path: the facing follows the segment direction.
    run(0.2, 0);
    expect(facingOf(entity).x).toBeCloseTo(1);
    expect(facingOf(entity).z).toBeCloseTo(0);
  });

  it("turns the facing when an enemy rounds a corner", () => {
    const L = Math.hypot(4, 4); // each leg is a unit vector (4/√32 ≈ 0.707)
    const corneredPath: PathWaypoint[][] = [
      [
        { x: 0, y: 0, z: 0 },
        { x: 4, y: 0, z: 4 },
        { x: 0, y: 0, z: 8 },
      ],
    ];
    spawnLevel(corneredPath);
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // First segment direction is (+4, +4)/√32.
    run(0.02, 0);
    expect(facingOf(entity).x).toBeCloseTo(4 / L);
    expect(facingOf(entity).z).toBeCloseTo(4 / L);

    // Force the enemy just past the corner (the corner sits at progress 0.5).
    entity.set(EnemyMotion, { ...motionOf(entity), pathProgress: 0.55 });
    run(0.02, 0.02);

    // Second segment direction is (-4, +4)/√32.
    expect(facingOf(entity).x).toBeCloseTo(-4 / L);
    expect(facingOf(entity).z).toBeCloseTo(4 / L);
  });

  it("keeps enemies at the path end when no removal callback is given (menu scene)", () => {
    const options = defaultOptions();
    options.onEnemyReachEnd = null;
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { pathProgress: 0.98, x: 9.8 })
    );

    run(0.2, 0, options);
    expect(countEndRequests()).toBe(1);

    // The enemy stays at the path end and the effect does not re-fire.
    expect(motionOf(entity).pathProgress).toBeGreaterThanOrEqual(1);
    run(0.2, 0.2, options);
    expect(countEndRequests()).toBe(1);
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
  });

  it("holds an enemy in place while a path-swap telegraph is in flight", () => {
    const entity = enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    // A pending cross: the jump fires at t = 1, so the enemy stands still until
    // then (and would otherwise keep walking).
    entity.add(
      PathSwap({ swaps: [], nextSwap: 0, telegraphReadyAt: 1, lastCrossAt: 0 })
    );

    run(0.2, 0.2);
    expect(motionOf(entity).pathProgress).toBe(0);
    expect(positionOf(entity).x).toBe(0);

    // At the jump time the telegraph has expired, so the enemy moves again.
    run(0.2, 1.2);
    expect(motionOf(entity).pathProgress).toBeCloseTo((10 * 0.2) / 10, 5);
  });

  it("keeps regeneration ticking while a path-swap telegraph is freezing movement", () => {
    const entity = enemyActions(testWorld).spawnEnemy(
      makeEnemy(1, { health: 50, regeneration: 10, pathProgress: 0, x: 0 })
    );
    // A pending cross: the jump fires at t = 0.2, so the enemy stands still
    // until then (and would otherwise keep walking).
    entity.add(
      PathSwap({
        swaps: [],
        nextSwap: 0,
        telegraphReadyAt: 0.2,
        lastCrossAt: 0,
      })
    );

    // t=0: frozen, establishes the regen baseline (no heal).
    run(0.2, 0);
    expect(motionOf(entity).pathProgress).toBe(0);
    expect(stateOf(entity).health).toBe(50);

    // t=0.1: still frozen — the enemy holds, but healing keeps ticking.
    run(0.2, 0.1);
    expect(motionOf(entity).pathProgress).toBe(0);
    expect(stateOf(entity).health).toBeCloseTo(51); // 10 * 0.1s

    // The freeze ends at t=0.2: the enemy walks again.
    run(0.2, 0.3);
    expect(motionOf(entity).pathProgress).toBeGreaterThan(0);
  });
});
