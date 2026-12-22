import { beforeEach, describe, expect, it } from "vitest";
import type { Entity } from "koota";

import { useGameStore } from "../../stores/useGameStore";
import { publishGameConfigToWorld } from "../publishGameConfig";
import { levelActions } from "../actions/levelActions";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../../types/game";
import type { BossSpawnStats } from "../../../utils/waveEnemyCounts";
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

// Body radii for the enemy types used below (the system reads `size` off the
// game config published on the world, so each is a full config with only
// `size` varied).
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

// A queued (not yet emitted) spawn. `portal` is the `SpawnsFrom` target (null
// = no portal, e.g. a path index outside the level's portal count). The
// relation — not `pathIndex` — drives the per-portal preview.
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
    // `testWorld` is a module singleton: sweep the portals / pending spawns
    // left by the previous test, and reset the store the system publishes to.
    for (const entity of testWorld.query(IsPendingSpawn)) entity.destroy();
    for (const entity of testWorld.query(IsPortal)) entity.destroy();
    for (const entity of testWorld.query(IsWaveState)) entity.destroy();
    // The system publishes onto the wave-state entity (spawned by the wave
    // system on its first tick); the fixture spawns it so the system has a
    // target to write. The preview record is an AoS trait: spawn it with the
    // entity (a tag-only spawn leaves the store unallocated).
    testWorld.spawn(IsWaveState, PortalNextEnemySize());
    // The system reads the level's paths from the `IsLevel` entity (no store
    // in the sim).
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
    // The simulation reads the enemy catalog from the world, so the fixture
    // publishes it like the level load does (the config is a parameter now).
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

  /** The published per-portal previews (the wave-state entity's trait). */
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
    // The next enemy for portal 0 is the fast (0.3), not the later tank.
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
    // After the first two emit, portal 0's next is the basic, portal 1's the
    // medic.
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
    // The boss (order 0) is skipped; portal 0 sizes to the fast.
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: 0.3 });
    // Once the fast emits too, the portal emits nothing more.
    fast.destroy();
    runPortalNextEnemySizeSystem(testWorld);
    expect(readSizes()).toEqual({ 0: null });
    // The boss is still queued, but it never sizes its portal.
    expect(boss).toBeDefined();
  });

  it("ignores a spawn whose path has no portal entity", () => {
    const p0 = spawnPortal(0);
    // Portal 1 exists but has no queued spawns: it reports `null`.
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
