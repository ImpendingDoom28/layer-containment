import { beforeEach, describe, expect, it } from "vitest";
import type { Entity } from "koota";

import { useGameStore } from "../../../app/stores/useGameStore";
import { publishGameConfigToWorld } from "../publishGameConfig";
import { levelActions } from "../actions/levelActions";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../../types/game";
import type { BossSpawnStats } from "../../mechanics/waveEnemyCounts";
import {
  IsPendingSpawn,
  IsPortal,
  IsWaveState,
  PendingSpawn,
  PortalNextEnemySize,
  PortalPath,
  SpawnQueue,
  SpawnsFrom,
} from "../traits/wave";
import { testWorld } from "../world";
import { runPortalNextEnemySizeSystem } from "./portalNextEnemySizeSystem";

// Body radii for the enemy types used below.
const enemyType = (id: EnemyType, size: number): EnemyConfig => ({
  id,
  name: id,
  health: 10,
  speed: 1,
  reward: 1,
  color: "#fff",
  size,
  healthLoss: 1,
  description: "",
});

const BOSS: BossSpawnStats = {
  name: "Boss",
  health: 1000,
  speed: 0.6,
  size: 1.4,
  healthLoss: 5,
  reward: 250,
};

const spawnPortal = (index: number): Entity =>
  testWorld.spawn(IsPortal, PortalPath({ index }));

// A queued (not yet emitted) spawn; `portal` is the `SpawnsFrom` target (null =
// no portal). The relation — not `pathIndex` — drives the per-portal preview.
const spawnPending = (
  order: number,
  type: EnemyType,
  portal: Entity | null,
  boss?: BossSpawnStats
): Entity => {
  const entity = testWorld.spawn(
    IsPendingSpawn,
    SpawnQueue({ order, delaySeconds: 0 }),
    PendingSpawn({
      type,
      upgrades: [],
      pathIndex: 0,
      stackKey: "",
      ...(boss ? { boss } : {}),
    })
  );
  if (portal) entity.add(SpawnsFrom(portal));
  return entity;
};

describe("runPortalNextEnemySizeSystem", () => {
  beforeEach(() => {
    // `testWorld` is a module singleton: sweep leftovers from the previous test.
    for (const entity of testWorld.query(IsPendingSpawn)) entity.destroy();
    for (const entity of testWorld.query(IsPortal)) entity.destroy();
    for (const entity of testWorld.query(IsWaveState)) entity.destroy();
    // The preview record is an AoS trait: spawn it with the entity (a tag-only
    // spawn leaves the store unallocated).
    testWorld.spawn(IsWaveState, PortalNextEnemySize());
    // The system reads the level's paths from the `IsLevel` entity.
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
      gridSize: 10,
      radius: 50,
      gridOffset: 0,
      tileSize: 1,
      pathWaypoints: [[{ x: 0, y: 0, z: 0 }]],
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
    useGameStore.setState({
      enemyTypes: {
        basic: enemyType("basic", 0.4),
        fast: enemyType("fast", 0.3),
        tank: enemyType("tank", 0.55),
        medic: enemyType("medic", 0.35),
      } as Record<EnemyType, EnemyConfig>,
      enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
    });
    // The simulation reads the enemy catalog from the world.
    publishGameConfigToWorld(testWorld, {
      towerTypes: null,
      enemyTypes: {
        basic: enemyType("basic", 0.4),
        fast: enemyType("fast", 0.3),
        tank: enemyType("tank", 0.55),
        medic: enemyType("medic", 0.35),
      } as Record<EnemyType, EnemyConfig>,
      enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      tileSize: 1,
      towerSellPriceMultiplier: 1,
      towerHeight: 1,
      fullRefund: true,
    });
  });

  /** The published per-portal previews. */
  const readSizes = (): Record<number, number | null> =>
    testWorld.queryFirst(IsWaveState)!.get(PortalNextEnemySize)!;

  it("returns null for every portal with an empty queue", () => {
    spawnPortal(0);
    spawnPortal(1);
    spawnPortal(2);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({
      0: null,
      1: null,
      2: null,
    });
  });

  it("reports the first (next) enemy per portal, in queue order", () => {
    const portal = spawnPortal(0);
    spawnPending(0, "fast", portal);
    spawnPending(1, "tank", portal);
    spawnPending(2, "basic", portal);
    spawnPending(3, "tank", portal);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.3 });
  });

  it("advances to the next enemy as the queue drains", () => {
    const portal = spawnPortal(0);
    const fast = spawnPending(0, "fast", portal);
    const tank = spawnPending(1, "tank", portal);
    const basic = spawnPending(2, "basic", portal);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.3 });
    fast.destroy();
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.55 });
    tank.destroy();
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.4 });
    basic.destroy();
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: null });
  });

  it("resolves per-portal next enemies across multiple portals", () => {
    const p0 = spawnPortal(0);
    const p1 = spawnPortal(1);
    const fast0 = spawnPending(0, "fast", p0);
    const tank1 = spawnPending(1, "tank", p1);
    spawnPending(2, "basic", p0);
    spawnPending(3, "medic", p1);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({
      0: 0.3,
      1: 0.55,
    });
    // After the first two emit, portal 0's next is the basic, portal 1's the medic.
    fast0.destroy();
    tank1.destroy();
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({
      0: 0.4,
      1: 0.35,
    });
  });

  it("skips bosses and falls through to the next regular enemy", () => {
    const portal = spawnPortal(0);
    const boss = spawnPending(0, "tank", portal, BOSS);
    const fast = spawnPending(1, "fast", portal);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.3 });
    fast.destroy();
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: null });
    expect(boss).toBeDefined();
  });

  it("ignores a spawn whose path has no portal entity", () => {
    const p0 = spawnPortal(0);
    spawnPortal(1);
    // No portal 5: this spawn carries no `SpawnsFrom`, so it sizes no portal.
    spawnPending(0, "tank", null);
    spawnPending(1, "fast", p0);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({
      0: 0.3,
      1: null,
    });
  });

  it("excludes a type with no known size (falls through to the next)", () => {
    const portal = spawnPortal(0);
    // "wraith" has no entry in `enemyTypes`, so portal 0 sizes to the basic.
    spawnPending(0, "wraith" as EnemyType, portal);
    spawnPending(1, "basic", portal);
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.4 });
  });
});
