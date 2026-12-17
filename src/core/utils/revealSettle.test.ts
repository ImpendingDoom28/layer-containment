import { beforeEach, describe, expect, it } from "vitest";

import { levelActions } from "../ecs/actions/levelActions";
import { CometReveal, IsLevel } from "../ecs/traits/level";
import { testWorld } from "../ecs/world";
import { isRevealSettled } from "./revealSettle";

// The settle time is `PORTAL_REVEAL_DURATION_S` (1.0) + a 0.3 buffer.
const SETTLE_AFTER_REVEAL = 1.3;

const spawnLevel = (run: number): void =>
  levelActions(testWorld).spawnLevelEntity({
    run,
    gridSize: 10,
    radius: 50,
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints: [
      [
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 0, z: 0 },
      ],
    ],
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

const setReveal = (
  reveal: {
    run: number;
    phase: "armed" | "revealed";
    revealedAt?: number;
  } | null
): void => {
  const level = testWorld.queryFirst(IsLevel);
  if (!level) throw new Error("no level entity");
  level.set(CometReveal, reveal);
};

describe("isRevealSettled", () => {
  beforeEach(() => {
    for (const entity of testWorld.query(IsLevel)) entity.destroy();
    spawnLevel(1);
  });

  it("treats a level with no comet reveal as settled", () => {
    setReveal(null);
    expect(isRevealSettled(testWorld, 0)).toBe(true);
  });

  it("treats a world with no level entity as settled", () => {
    for (const entity of testWorld.query(IsLevel)) entity.destroy();
    expect(isRevealSettled(testWorld, 0)).toBe(true);
  });

  it("is not settled while the comet is still in flight (armed)", () => {
    setReveal({ run: 1, phase: "armed" });

    // The portals have not even been struck yet, no matter how much time has
    // passed.
    expect(isRevealSettled(testWorld, 100)).toBe(false);
  });

  it("holds while the portals are still rising out of the scorch", () => {
    // The comet struck at sim time 0, so the reveal settles exactly at
    // `SETTLE_AFTER_REVEAL` (no float offset in the arithmetic).
    setReveal({
      run: 1,
      phase: "revealed",
      revealedAt: 0,
    });

    expect(isRevealSettled(testWorld, SETTLE_AFTER_REVEAL - 0.1)).toBe(false);
    expect(isRevealSettled(testWorld, SETTLE_AFTER_REVEAL)).toBe(true);
  });

  it("is not settled when the impact time is missing", () => {
    setReveal({ run: 1, phase: "revealed" });

    expect(isRevealSettled(testWorld, 100)).toBe(false);
  });

  it("treats a stale reveal from a previous level as settled", () => {
    // A reveal left over from an earlier level (a different run id) must not
    // hold the current level's spawns.
    setReveal({
      run: 1001,
      phase: "armed",
    });

    expect(isRevealSettled(testWorld, 0)).toBe(true);
  });
});
