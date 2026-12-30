import { beforeEach, describe, expect, it } from "vitest";

import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { portalActions } from "../actions/portalActions";
import { runActions } from "../actions/runActions";
import { towerActions } from "../actions/towerActions";
import { waveActions } from "../actions/waveActions";
import { getEnemySnapshots } from "../selectors/enemySnapshots";
import { getTowersFromWorld } from "../selectors/towerSnapshots";
import { EnemyState, IsBoss, type EnemyStateData } from "../traits/enemy";
import { CometReveal, IsLevel, LevelRun } from "../traits/level";
import { IsRun, PendingUpgrade, requestWin, UpgradeStack } from "../traits/gameRun";
import {
  IsPendingSpawn,
  IsPortal,
  IsWave,
  IsWaveState,
  PendingSpawn,
  SpawnQueue,
  SpawnsFrom,
  WaveReadiness,
} from "../traits/wave";
import { WaveCounter } from "../traits/runProgress";
import { testWorld } from "../world";
import { publishGameConfigToWorld } from "../publishGameConfig";
import { waveClearedPulseReceipt } from "../traits/event";
import { useGameStore } from "../../../app/stores/useGameStore";
import { useLevelStore } from "../../../app/stores/useLevelStore";
import { upgradeActions } from "../actions/upgradeActions";
import { upgradeGateRequest } from "../traits/event";
import type {
  BossConfig,
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  PathWaypoint,
  TowerConfig,
  TowerType,
  WaveConfig,
} from "../../types/game";
import { getTowerSellPrice } from "../../mechanics/towerSellPrice";
import { runWaveSystem } from "./waveSystem";

const armoredUpgrade: EnemyUpgradeConfig = {
  id: "armored",
  name: "Armored",
  description: "+50% health",
  displayRank: 1,
  indicatorColor: "#6b7280",
  tiers: [
    { healthMultiplier: 1.5, rewardMultiplier: 1.05 },
    { healthMultiplier: 1.75, rewardMultiplier: 1.105 },
    { healthMultiplier: 2, rewardMultiplier: 1.1875 },
  ],
};

const swiftUpgrade: EnemyUpgradeConfig = {
  id: "swift",
  name: "Swift",
  description: "+35% speed",
  displayRank: 1,
  indicatorColor: "#facc15",
  tiers: [
    { speedMultiplier: 1.35, rewardMultiplier: 1.1 },
    { speedMultiplier: 1.5, rewardMultiplier: 1.04 },
    { speedMultiplier: 1.7, rewardMultiplier: 1.0555 },
  ],
};

const slowResistanceUpgrade: EnemyUpgradeConfig = {
  id: "slowResistance",
  name: "Unstoppable",
  description: "Slow resistance",
  displayRank: 1,
  indicatorColor: "#8b5cf6",
  tiers: [
    { slowResistance: 0.25, rewardMultiplier: 1.05 },
    { slowResistance: 0.65, rewardMultiplier: 1.05 },
    { slowResistance: 1, rewardMultiplier: 1.115 },
  ],
};

const slowConfig: TowerConfig = {
  id: "slow",
  name: "Slow Tower",
  cost: 75,
  damage: 10,
  range: 3,
  fireRate: 0.8,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 10,
  color: "#8b5cf6",
  description: "Slows enemies on hit",
  model: { url: "assets/models/tower_slow.glb", node: "Tower_Slow_ROOT" },
  muzzle: { muzzle: { x: 0, y: 0.55, z: 0.63 } },
  slowAmount: 0.7,
  slowDuration: 3,
};

const basicConfig: EnemyConfig = {
  id: "basic",
  name: "Basic",
  health: 10,
  speed: 1,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  description: "",
};

const tankConfig: EnemyConfig = {
  id: "tank",
  name: "Tank",
  health: 200,
  speed: 0.8,
  reward: 25,
  color: "#6366f1",
  size: 0.55,
  healthLoss: 2,
  description: "",
};

const colossusBoss = {
  name: "Colossus",
  everyNthWave: 4,
  baseStats: {
    health: 1000,
    speed: 0.6,
    size: 1.4,
    healthLoss: 5,
    reward: 250,
  },
  hpGrowthPerAppearance: 1.5,
};

const defaultWaveConfigs: WaveConfig[] = [
  {
    spawnCap: 3,
    enemies: [{ type: "basic", count: 3, spawnInterval: 0.5 }],
  },
  {
    spawnCap: 1,
    enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
  },
];

const pathWaypoints: PathWaypoint[][] = [
  [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ],
];

// The sim reads the wave plan and paths from the `IsLevel` entity.
const spawnLevelPlan = (
  waveConfigs: WaveConfig[],
  boss: BossConfig | null = null
): void =>
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize: 10,
    radius: 50,
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints,
    totalWaves: waveConfigs.length,
    waveConfigs,
    boss,
    buildings: [],
    enemyWeights: null,
    waters: [],
    canyons: [],
    blockage: null,
    projectiles: [],
    quests: [],
  });

let nextId = 0;

const tick = (simulationTimeSeconds: number, canResolveGameplay = true) =>
  runWaveSystem(
    testWorld,
    {
      deltaSeconds: 0.05,
      simulationTimeSeconds,
      canResolveGameplay,
    },
    () => ++nextId
  );

const startWave = () => waveActions(testWorld).startWave();

const getRemainingEnemiesInWave = () =>
  waveActions(testWorld).getRemainingEnemiesInWave();

/** The run's current wave. */
const getCurrentWave = (): number =>
  testWorld.queryFirst(IsRun)?.get(WaveCounter)?.currentWave ?? 0;

/** The wave system's published readiness flags. */
const getWaveReadiness = (): {
  nextWaveReady: boolean;
  revealSettled: boolean;
} => {
  const entity = testWorld.queryFirst(IsWaveState);
  const readiness = entity?.get(WaveReadiness);
  if (!readiness) throw new Error("no wave-state entity");
  return {
    nextWaveReady: readiness.nextWaveReady,
    revealSettled: readiness.revealSettled,
  };
};

/** The pending wave-cleared pulse receipts. */
const countPulseReceipts = (): number =>
  testWorld.query(waveClearedPulseReceipt).length;

/** Writes the level entity's comet reveal. */
const setCometReveal = (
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

/** The level entity's run id. */
const getLevelRun = (): number =>
  testWorld.queryFirst(IsLevel)?.get(LevelRun)?.run ?? 0;

describe("runWaveSystem", () => {
  beforeEach(() => {
    // `testWorld` is a module singleton: entities leak across tests.
    towerActions(testWorld).clearAllTowers();
    runActions(testWorld).endRun();
    portalActions(testWorld).clearPortals();
    for (const entity of testWorld.query(IsWave)) entity.destroy();
    for (const entity of testWorld.query(IsPendingSpawn)) entity.destroy();
    // The wave system spawns the wave-state entity on its first tick.
    for (const entity of testWorld.query(IsWaveState)) entity.destroy();
    // The upgrade-gate receipt is drained by an event sink these tests don't run.
    for (const entity of testWorld.query(upgradeGateRequest)) entity.destroy();
    useLevelStore.getState().resetLevelState(testWorld);
    useGameStore.setState({
      enemyTypes: {
        basic: basicConfig,
        tank: tankConfig,
      } as Record<EnemyType, EnemyConfig>,
      towerTypes: {
        slow: slowConfig,
      } as Record<TowerType, TowerConfig>,
      enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
    });
    // The simulation reads the game config from the world, not the store.
    publishGameConfigToWorld(testWorld, {
      towerTypes: { slow: slowConfig } as Record<TowerType, TowerConfig>,
      enemyTypes: {
        basic: basicConfig,
        tank: tankConfig,
      } as Record<EnemyType, EnemyConfig>,
      enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      tileSize: 1,
      towerSellPriceMultiplier: 1,
      towerHeight: 1,
      fullRefund: true,
    });
    // The wave plan lives on the level entity.
    spawnLevelPlan(defaultWaveConfigs);
    // The per-run entities the win path needs.
    runActions(testWorld).startRun();
    portalActions(testWorld).spawnPortal(0);
    // Clear any leftover upgrade picks from earlier tests.
    const runEntity = testWorld.queryFirst(IsRun);
    if (runEntity) runEntity.set(UpgradeStack, []);
    nextId = 0;
  });

  it("uses simulation seconds without separate pause-duration accounting", () => {
    startWave();
    expect(getRemainingEnemiesInWave()).toBe(3);
    tick(10);
    tick(10.5);
    expect(getEnemySnapshots(testWorld)).toHaveLength(2);

    tick(20, false);
    expect(getEnemySnapshots(testWorld)).toHaveLength(2);

    tick(10.75);
    expect(getEnemySnapshots(testWorld)).toHaveLength(2);
    tick(11);
    expect(getEnemySnapshots(testWorld)).toHaveLength(3);
    expect(getRemainingEnemiesInWave()).toBe(3);
  });

  it("does not start another wave until spawned and living enemies are cleared", () => {
    startWave();
    tick(1);
    startWave();
    expect(getCurrentWave()).toBe(1);

    tick(1.5);
    tick(2);
    for (const enemy of getEnemySnapshots(testWorld)) {
      enemyActions(testWorld).removeEnemy(enemy.id, false);
    }
    tick(2.5);
    startWave();
    expect(getCurrentWave()).toBe(1);
    tick(3.1);
    startWave();
    expect(getCurrentWave()).toBe(2);
  });

  it("ends the build-phase full refund for towers placed before the wave starts", () => {
    // A tower placed before wave 1 refunds its full cost while the phase is live.
    towerActions(testWorld).spawnTower(1, "slow", 0, 0, 0, 0, true);
    const towers = getTowersFromWorld(testWorld);
    expect(getTowerSellPrice(towers[0], 0.75)).toBe(75);

    startWave();

    // Once the wave starts the tower sells for the standard fraction (floor(75 * 0.75) = 56).
    const towerAfterWaveStart = getTowersFromWorld(testWorld)[0];
    expect(towerAfterWaveStart?.placedBetweenWaves).toBe(false);
    expect(getTowerSellPrice(towerAfterWaveStart, 0.75)).toBe(56);
  });

  it("requests the win (ECS) only after the final wave has started and cleared", () => {
    spawnLevelPlan([
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave();
    tick(1);
    enemyActions(testWorld).removeEnemy(1, false);
    // The clear is observed at 1.4; the 0.45s completion budget defers the win.
    tick(1.4);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false);
    tick(2);
    // The IsWave entity is gone once the request is raised, so the win can't fire twice.
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(true);
    expect(testWorld.queryFirst(IsWave)).toBeUndefined();
  });

  it("still requests the win when the final wave clears within 0.3s of its first spawn", () => {
    spawnLevelPlan([
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave();
    tick(1);
    enemyActions(testWorld).removeEnemy(1, false);
    // The completion budget is measured from the clear, not the first spawn.
    tick(1.2);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false);
    tick(1.4);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false);
    tick(1.7);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(true);
  });

  it("does not offer or start the next wave during the completion delay", () => {
    // A single-enemy first wave so it spawns and clears quickly.
    spawnLevelPlan([
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave();
    tick(1);
    enemyActions(testWorld).removeEnemy(1, false); // wave 1 clears at t=1

    // Starting during the budget must be a no-op — otherwise the wave resets and
    // the completion step is skipped.
    tick(1.2);
    expect(getWaveReadiness().nextWaveReady).toBe(false);
    tick(1.4);
    expect(getWaveReadiness().nextWaveReady).toBe(false);
    startWave();
    expect(getCurrentWave()).toBe(1);

    // Once the budget elapses the wave is finished.
    tick(1.7);
    tick(1.75);
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(2);
  });

  it("does not prebuild the next wave's queue while an empty wave is in flight", () => {
    // An empty wave 1 never sets `startedAt`, so it reads as cleared immediately.
    // Prebuilding under the active `IsWave` would drain, consume, and rebuild the
    // queue — spawning wave 2's enemies twice.
    spawnLevelPlan([
      {
        spawnCap: 0,
        enemies: [],
      },
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave(); // empty
    tick(1);
    expect(testWorld.query(IsPendingSpawn)).toHaveLength(0);
    tick(1.4);
    expect(testWorld.query(IsPendingSpawn)).toHaveLength(0);
    tick(2);
    tick(2.05);
    expect(testWorld.query(IsPendingSpawn)).toHaveLength(1);
    startWave();
    expect(getCurrentWave()).toBe(2);
    tick(2.2);
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
  });

  it("drains the queue in order even when delays are non-monotonic", () => {
    // The drain must take the lower order first: letting the earlier-due order go
    // first pushes the cursor past the not-yet-due one, which could then never
    // drain. The delays are seeded directly — a config can't reproduce this.
    startWave();
    const spawnAtOrder = (order: number) => {
      for (const entity of testWorld.query(IsPendingSpawn, SpawnQueue)) {
        if (entity.get(SpawnQueue)!.order === order) return entity;
      }
      return null;
    };
    spawnAtOrder(0)!.set(SpawnQueue, { order: 0, delaySeconds: 0 });
    spawnAtOrder(1)!.set(SpawnQueue, { order: 1, delaySeconds: 0.5 });
    // Non-monotonic: due half a second *before* order 1.
    spawnAtOrder(2)!.set(SpawnQueue, { order: 2, delaySeconds: -0.5 });

    tick(1);
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
    tick(1.1); // order 2 is due but must not drain ahead of order 1
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
    tick(1.6);
    expect(getEnemySnapshots(testWorld)).toHaveLength(2);
    tick(1.7);
    expect(getEnemySnapshots(testWorld)).toHaveLength(3);
  });

  it("keeps the next wave ready after the build phase prebuilds its queue", () => {
    // A single-enemy first wave so it spawns and clears quickly.
    spawnLevelPlan([
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
      {
        spawnCap: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave();
    tick(1);
    enemyActions(testWorld).removeEnemy(1, false); // clears at t=1
    tick(1.5);
    tick(2);
    tick(2.05); // the build phase prebuilds wave 2's queue
    expect(getWaveReadiness().nextWaveReady).toBe(true);

    // The frame after the prebuild exists must not hold the clear — counting it
    // hid the "start next wave" button forever.
    tick(2.1);
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    expect(getRemainingEnemiesInWave()).toBe(0);
    startWave();
    expect(getCurrentWave()).toBe(2);
  });

  it("does not offer or start wave 1 while the comet is still in flight", () => {
    const run = getLevelRun();
    // The portals have not been struck yet, so wave 1 must not start.
    setCometReveal({ run, phase: "armed" });

    tick(1);
    expect(getWaveReadiness().revealSettled).toBe(false);
    // `nextWaveReady` is independent of the reveal.
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(0);
  });

  it("holds wave 1 until the comet reveal has settled on the ground", () => {
    const run = getLevelRun();
    // Struck at sim time 1.0; settles 1.3s later (1.0s rise + 0.3s buffer).
    setCometReveal({
      run,
      phase: "revealed",
      revealedAt: 1.0,
    });

    // Before the settle time elapses, wave 1 cannot start.
    tick(2.2);
    expect(getWaveReadiness().revealSettled).toBe(false);
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(0);

    // Once the reveal has settled, wave 1 can start.
    tick(2.4);
    expect(getWaveReadiness().revealSettled).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(1);
  });

  it("treats a stale reveal from a previous level as settled", () => {
    // A reveal with a different run id must not hold the current level's wave 1.
    const run = getLevelRun();
    setCometReveal({
      run: run + 1000,
      phase: "armed",
    });

    tick(1);
    expect(getWaveReadiness().revealSettled).toBe(true);
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(1);
  });

  describe("upgrade gate", () => {
    // Clears wave 1 and lets the 0.45s completion budget run, opening the gate.
    const clearWave1AndOpenGate = () => {
      startWave();
      tick(1);
      enemyActions(testWorld).removeEnemy(1, false);
      tick(1.5);
      tick(2);
    };

    it("offers the Unstoppable upgrade only when a slow tower is placed", () => {
      useGameStore.setState({
        enemyUpgrades: {
          swift: swiftUpgrade,
          slowResistance: slowResistanceUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      });
      // The simulation reads the catalog from the world, so republish after the change.
      publishGameConfigToWorld(testWorld, {
        towerTypes: { slow: slowConfig } as Record<TowerType, TowerConfig>,
        enemyTypes: {
          basic: basicConfig,
          tank: tankConfig,
        } as Record<EnemyType, EnemyConfig>,
        enemyUpgrades: {
          swift: swiftUpgrade,
          slowResistance: slowResistanceUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
        tileSize: 1,
        towerSellPriceMultiplier: 1,
        towerHeight: 1,
        fullRefund: true,
      });
      // The gate reads the world, not the store mirror.
      towerActions(testWorld).spawnTower(100, "slow", 0, 0, 0, 0);

      spawnLevelPlan([
        {
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
        {
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
      ]);

      clearWave1AndOpenGate();

      // The system raises an `upgradeGateRequest` receipt (Unstoppable pre-filtered).
      const receipt = testWorld.queryFirst(upgradeGateRequest);
      expect(receipt).toBeDefined();
      expect(receipt?.get(upgradeGateRequest)?.upgradeIds).toContain(
        "slowResistance"
      );
      expect(receipt?.get(upgradeGateRequest)?.upgradeIds).toContain("swift");
    });

    it("hides the Unstoppable upgrade when no slow tower is placed", () => {
      useGameStore.setState({
        enemyUpgrades: {
          swift: swiftUpgrade,
          slowResistance: slowResistanceUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      });
      // Republish after the store change: the sim reads the world's catalog.
      publishGameConfigToWorld(testWorld, {
        towerTypes: { slow: slowConfig } as Record<TowerType, TowerConfig>,
        enemyTypes: {
          basic: basicConfig,
          tank: tankConfig,
        } as Record<EnemyType, EnemyConfig>,
        enemyUpgrades: {
          swift: swiftUpgrade,
          slowResistance: slowResistanceUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
        tileSize: 1,
        towerSellPriceMultiplier: 1,
        towerHeight: 1,
        fullRefund: true,
      });
      spawnLevelPlan([
        {
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
        {
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
      ]);

      clearWave1AndOpenGate();

      const receipt = testWorld.queryFirst(upgradeGateRequest);
      expect(receipt).toBeDefined();
      expect(receipt?.get(upgradeGateRequest)?.upgradeIds).not.toContain(
        "slowResistance"
      );
      expect(receipt?.get(upgradeGateRequest)?.upgradeIds).toContain("swift");
    });

    it("raises the wave-cleared pulse receipt exactly once per clear", () => {
      useGameStore.setState({
        enemyUpgrades: {
          swift: swiftUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      });
      // Republish after the store change: the sim reads the world's catalog.
      publishGameConfigToWorld(testWorld, {
        towerTypes: { slow: slowConfig } as Record<TowerType, TowerConfig>,
        enemyTypes: {
          basic: basicConfig,
          tank: tankConfig,
        } as Record<EnemyType, EnemyConfig>,
        enemyUpgrades: {
          swift: swiftUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
        tileSize: 1,
        towerSellPriceMultiplier: 1,
        towerHeight: 1,
        fullRefund: true,
      });
      // The event sink doesn't run here, so clear earlier leftovers first.
      for (const entity of testWorld.query(waveClearedPulseReceipt)) {
        entity.destroy();
      }

      spawnLevelPlan([
        {
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
        {
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
      ]);

      expect(countPulseReceipts()).toBe(0);
      clearWave1AndOpenGate();
      // The completion branch re-runs every frame until the budget elapses.
      expect(countPulseReceipts()).toBe(1);
      // The receipt carries the clear's simulation time.
      const receipt = testWorld.queryFirst(waveClearedPulseReceipt)!;
      expect(receipt.get(waveClearedPulseReceipt)!.clearedAt).toBeGreaterThan(
        0
      );

      // The offer blocks the next wave until a pick is accepted.
      startWave();
      expect(getCurrentWave()).toBe(1);
      expect(upgradeActions(testWorld).pickUpgrade("swift")).toBe(true);
      // The second wave gets its own beat when it clears.
      startWave();
      tick(2);
      enemyActions(testWorld).removeEnemy(2, false);
      tick(2.5);
      expect(countPulseReceipts()).toBe(2);
    });
  });

  describe("ECS state", () => {
    it("stores the wave queue as per-spawn entities with a SpawnsFrom relation", () => {
      startWave();
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      const orders: number[] = [];
      testWorld
        .query(IsPendingSpawn, SpawnQueue)
        .readEach(([queue]) => orders.push(queue.order));
      expect(orders.sort((a, b) => a - b)).toEqual([0, 1, 2]);
      // "What will portal X emit next" is a query.
      const portal = testWorld.queryFirst(IsPortal)!;
      expect(testWorld.query(IsPendingSpawn, SpawnsFrom(portal)).length).toBe(
        3
      );
    });

    it("prebuilds the next wave during the build phase and reuses it on start", () => {
      tick(0);
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      const prebuilt = testWorld
        .query(IsPendingSpawn)
        .map(Number)
        .sort((a, b) => a - b);
      startWave(); // reuses the prebuild (same stack → no rebuild)
      const after = testWorld
        .query(IsPendingSpawn)
        .map(Number)
        .sort((a, b) => a - b);
      expect(after).toHaveLength(3);
      // The same three entities survive.
      expect(after).toEqual(prebuilt);
    });

    it("rebuilds when the upgrade stack changes during the build phase", () => {
      useGameStore.setState({
        enemyUpgrades: { armored: armoredUpgrade } as never,
      });
      tick(0);
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      // The stack key changes, so the queue is rebuilt.
      upgradeActions(testWorld).pickUpgrade("armored");
      tick(0.1);
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      // The rebuilt queue carries the new stack key.
      let key = "";
      testWorld.query(IsPendingSpawn, PendingSpawn).readEach(([data]) => {
        key = data.stackKey;
      });
      expect(key).toBe("armored");
    });

    it("cascades pending-spawn teardown to the portals (autoDestroy)", () => {
      startWave();
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      // Queued spawns follow the portals (`SpawnsFrom` autoDestroy: "orphan").
      portalActions(testWorld).clearPortals();
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(0);
    });
  });

  describe("boss waves", () => {
    // Advances to `targetWave` (1-based), ending with its first spawn done.
    const reachWave = (targetWave: number, baseTime: number) => {
      let time = baseTime;
      for (let ticks = 0; getCurrentWave() < targetWave; ticks++) {
        if (ticks > 10 * targetWave) throw new Error("Boss wave stalled");
        for (const e of getEnemySnapshots(testWorld)) {
          enemyActions(testWorld).removeEnemy(e.id, false);
        }
        time += 1;
        tick(time);
        const offer = testWorld.queryFirst(IsRun)?.get(PendingUpgrade);
        if (offer) expect(upgradeActions(testWorld).pickUpgrade(offer[0])).toBe(true);
        startWave();
        time += 0.05;
      }
      // Two ticks: the spawn loop emits one enemy per tick.
      tick(time);
      tick(time + 0.55);
      expect(getCurrentWave()).toBe(targetWave);
    };

    const getBossState = (): EnemyStateData | null => {
      let boss: EnemyStateData | null = null;
      testWorld.query(IsBoss, EnemyState).readEach(([state]) => {
        if (boss === null) boss = state;
      });
      return boss;
    };

    it("spawns the boss alongside the regular wave every 4th wave", () => {
      spawnLevelPlan(
        Array.from({ length: 8 }, () => ({
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        })),
        colossusBoss
      );

      reachWave(3, 1);
      expect(getBossState()).toBe(null);

      // Wave 4: the boss joins the unchanged regular wave at t=0.
      reachWave(4, 5);
      const boss = getBossState();
      expect(boss).not.toBe(null);
      expect(boss!.name).toBe("Colossus");
      expect(boss!.health).toBe(1000);
      expect(boss!.maxHealth).toBe(1000);
      expect(boss!.size).toBe(1.4);
      expect(boss!.healthLoss).toBe(5);
      // Regular wave (1) + the boss = 2 entities.
      expect(getEnemySnapshots(testWorld)).toHaveLength(2);
    });

    it("scales the boss health per later appearance", () => {
      spawnLevelPlan(
        Array.from({ length: 8 }, () => ({
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        })),
        colossusBoss
      );

      reachWave(4, 1);
      expect(getBossState()?.health).toBe(1000); // 1.5^0
      reachWave(8, 5);
      expect(getBossState()?.health).toBe(1500); // 1.5^1
    });

    it("applies the player's upgrade stack to the boss like a regular enemy", () => {
      spawnLevelPlan(
        Array.from({ length: 8 }, () => ({
          spawnCap: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        })),
        colossusBoss
      );
      reachWave(3, 1);
      // Armored I: +50% HP → the boss's 1000 base becomes 1500.
      useGameStore.setState({
        enemyUpgrades: { armored: armoredUpgrade } as never,
      });
      // Republish after the store change: the sim reads the world's catalog.
      publishGameConfigToWorld(testWorld, {
        towerTypes: { slow: slowConfig } as Record<TowerType, TowerConfig>,
        enemyTypes: {
          basic: basicConfig,
          tank: tankConfig,
        } as Record<EnemyType, EnemyConfig>,
        enemyUpgrades: { armored: armoredUpgrade } as Record<
          EnemyUpgradeId,
          EnemyUpgradeConfig
        >,
        tileSize: 1,
        towerSellPriceMultiplier: 1,
        towerHeight: 1,
        fullRefund: true,
      });
      reachWave(4, 5);
      const boss = getBossState();
      expect(boss!.health).toBe(1500);
      expect(boss!.maxHealth).toBe(1500);
      expect(boss!.upgrades).toEqual(["armored"]);
    });
  });
});
