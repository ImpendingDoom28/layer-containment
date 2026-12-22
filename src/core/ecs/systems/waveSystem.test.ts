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
import { IsRun, requestWin, UpgradeStack } from "../traits/gameRun";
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
import { useGameStore } from "../../stores/useGameStore";
import { useLevelStore } from "../../stores/useLevelStore";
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
import { getTowerSellPrice } from "../../utils/towerSellPrice";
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
    totalEnemies: 3,
    enemies: [{ type: "basic", count: 3, spawnInterval: 0.5 }],
  },
  {
    totalEnemies: 1,
    enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
  },
];

const pathWaypoints: PathWaypoint[][] = [
  [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ],
];

// The wave plan (configs, count, boss) and the paths are the level's static
// data: the sim reads them from the `IsLevel` entity, so a test with a
// different plan re-spawns the entity instead of writing the store.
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

/** The run's current wave (the `IsRun` entity's wave counter). */
const getCurrentWave = (): number =>
  testWorld.queryFirst(IsRun)?.get(WaveCounter)?.currentWave ?? 0;

/** The wave system's published readiness flags (the wave-state entity). */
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

/** The pending wave-cleared pulse receipts (drained by the event sink). */
const countPulseReceipts = (): number =>
  testWorld.query(waveClearedPulseReceipt).length;

/** Writes the level entity's comet reveal (the `CometReveal` trait). */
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

/** The level entity's run id (the `LevelRun` trait). */
const getLevelRun = (): number =>
  testWorld.queryFirst(IsLevel)?.get(LevelRun)?.run ?? 0;

describe("runWaveSystem", () => {
  beforeEach(() => {
    // `testWorld` is a module singleton: entities spawned by earlier tests
    // (or by the combat test file's shared world) leak across tests, so
    // clear them every time — the world, not just the store, is the source
    // of truth for the slow-tower upgrade gate and the wave/run/portal state.
    towerActions(testWorld).clearAllTowers();
    runActions(testWorld).endRun();
    portalActions(testWorld).clearPortals();
    for (const entity of testWorld.query(IsWave)) entity.destroy();
    for (const entity of testWorld.query(IsPendingSpawn)) entity.destroy();
    // The wave-state entity (readiness, portal previews) is world state now:
    // sweep it like the level store's reset does, so every test starts without
    // one (the wave system spawns it on its first tick).
    for (const entity of testWorld.query(IsWaveState)) entity.destroy();
    // The upgrade-gate receipt is drained by the event sink system, which does
    // not run in these tests: sweep it so a stale gate from an earlier test
    // never leaks into the next one's assertions.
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
    // The simulation reads the game config from the world (the store stays
    // the view layer's copy), so the fixture publishes it like the level
    // store's `initializeLevelState` does (the config is a parameter now —
    // the ECS core reads no store).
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
    // `currentWave` is the run's progress (the `IsRun` entity's wave
    // counter); the wave plan lives on the level entity.
    spawnLevelPlan(defaultWaveConfigs);
    // The per-run entities the win path needs (the session spawns them in
    // production; the tests drive the world directly).
    runActions(testWorld).startRun();
    portalActions(testWorld).spawnPortal(0);
    // The run's upgrade pick stack rides the run entity now (the world is the
    // source of truth): clear any leftover picks from earlier tests.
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
    // A tower placed during the build phase (before wave 1): it refunds its
    // full cost while the build phase is live. The snapshots are re-read from
    // the world (the source of truth) for the sell-price assertions.
    towerActions(testWorld).spawnTower(1, "slow", 0, 0, 0, 0, true);
    const towers = getTowersFromWorld(testWorld);
    expect(getTowerSellPrice(towers[0], 0.75)).toBe(75);

    startWave();

    // The moment the wave starts, the build phase is over: the tower now
    // sells for the standard fraction (floor(75 * 0.75) = 56).
    const towerAfterWaveStart = getTowersFromWorld(testWorld)[0];
    expect(towerAfterWaveStart?.placedBetweenWaves).toBe(false);
    expect(getTowerSellPrice(towerAfterWaveStart, 0.75)).toBe(56);
  });

  it("requests the win (ECS) only after the final wave has started and cleared", () => {
    spawnLevelPlan([
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave();
    tick(1);
    enemyActions(testWorld).removeEnemy(1, false);
    // The clear is first observed at 1.4; the 0.45s completion budget keeps
    // the win pending until 1.85.
    tick(1.4);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false);
    tick(2);
    // The win is an ECS request raised on the run entity; `runWinSystem`
    // (the pipeline, same pass) resolves it. The IsWave entity is gone once
    // the request is raised, so the win can never fire twice.
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(true);
    expect(testWorld.queryFirst(IsWave)).toBeUndefined();
  });

  it("still requests the win when the final wave clears within 0.3s of its first spawn", () => {
    spawnLevelPlan([
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave();
    tick(1);
    enemyActions(testWorld).removeEnemy(1, false);
    // Cleared only 0.2s after the first spawn: the completion budget is
    // measured from the clear, so the win is deferred until 0.45s past it.
    tick(1.2);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false);
    tick(1.4);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false);
    tick(1.7);
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(true);
  });

  it("does not offer or start the next wave during the completion delay", () => {
    // A single-enemy first wave so it can fully spawn and clear quickly.
    spawnLevelPlan([
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave(); // wave 1
    tick(1); // the single enemy spawns
    enemyActions(testWorld).removeEnemy(1, false); // wave 1 clears at t=1

    // 0.2s after the clear, the 0.45s completion budget is still pending.
    // The next wave must not be offered, and starting it must be a no-op —
    // doing so would reset the wave and skip the completion step.
    tick(1.2);
    expect(getWaveReadiness().nextWaveReady).toBe(false);
    tick(1.4);
    expect(getWaveReadiness().nextWaveReady).toBe(false);
    startWave();
    expect(getCurrentWave()).toBe(1);

    // Once the budget elapses (0.45s past the clear) the wave is finished;
    // readiness updates on the following frame and the next wave can start.
    tick(1.7);
    tick(1.75);
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(2);
  });

  it("does not prebuild the next wave's queue while an empty wave is in flight", () => {
    // An empty wave 1: no spawns ever drain, so its `startedAt` is never
    // set and the wave reads as "cleared" from its first tick. The build
    // phase must not turn on (and prebuild wave 2's queue under the active
    // `IsWave`) in that case — the queue would be drained early, consumed,
    // and rebuilt by `startWave`, spawning wave 2's enemies twice.
    spawnLevelPlan([
      {
        totalEnemies: 0,
        enemies: [],
      },
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave(); // wave 1 (empty)
    tick(1);
    expect(testWorld.query(IsPendingSpawn)).toHaveLength(0); // no prebuild
    tick(1.4); // the clear is observed (clearedAt = 1.4)
    expect(testWorld.query(IsPendingSpawn)).toHaveLength(0); // still none

    // Once the 0.45s completion budget elapses the empty wave is done: the
    // build phase prebuilds wave 2 exactly once, and starting wave 2
    // reuses that queue — one enemy, not two.
    tick(2);
    tick(2.05);
    expect(testWorld.query(IsPendingSpawn)).toHaveLength(1);
    startWave();
    expect(getCurrentWave()).toBe(2);
    tick(2.2);
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
  });

  it("drains the queue in order even when delays are non-monotonic", () => {
    // A negative `spawnInterval` passes the level schema and yields a
    // non-monotonic delay sequence: the later order's delay is due before
    // the earlier one's. The drain must still take the lower order first —
    // letting the earlier-due order drain first would push the cursor past
    // the not-yet-due one, which could then never drain and the wave could
    // not clear. The queue's delays are seeded directly (the wave queue
    // builder randomizes the group order, so a config cannot reproduce this
    // sequence deterministically).
    startWave(); // wave 1: three pending spawns, orders 0..2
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

    tick(1); // order 0 (delay 0) drains
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
    tick(1.1); // order 1 (delay 0.5) is not due yet; order 2 (delay -0.5)
    // is due but must not drain ahead of it
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
    tick(1.6); // order 1's delay is due — the lower order drains first
    expect(getEnemySnapshots(testWorld)).toHaveLength(2);
    tick(1.7); // order 2 drains next — the cursor never skipped it
    expect(getEnemySnapshots(testWorld)).toHaveLength(3);
  });

  it("keeps the next wave ready after the build phase prebuilds its queue", () => {
    // A single-enemy first wave so it can fully spawn and clear quickly.
    spawnLevelPlan([
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
      {
        totalEnemies: 1,
        enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
      },
    ]);

    startWave(); // wave 1
    tick(1); // the single enemy spawns
    enemyActions(testWorld).removeEnemy(1, false); // wave 1 clears at t=1
    tick(1.5); // the clear is observed (clearedAt = 1.5)
    tick(2); // the 0.45s completion budget elapses; the wave entity is gone
    tick(2.05); // the build phase prebuilds wave 2's queue
    expect(getWaveReadiness().nextWaveReady).toBe(true);

    // The frame after the prebuild exists: it must not hold the clear —
    // counting it kept `nextWaveReady` false and hid the "start next wave"
    // button forever (the prebuild is the *next* wave's, not the field's).
    tick(2.1);
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    expect(getRemainingEnemiesInWave()).toBe(0);
    startWave();
    expect(getCurrentWave()).toBe(2);
  });

  it("does not offer or start wave 1 while the comet is still in flight", () => {
    const run = getLevelRun();
    // The comet is in flight (the reveal is `armed`): the portals have not
    // been struck yet, so wave 1 must not be offered or started.
    setCometReveal({ run, phase: "armed" });

    tick(1);
    expect(getWaveReadiness().revealSettled).toBe(false);
    // `nextWaveReady` is independent of the reveal: it stays true so the
    // "waiting for the next wave" pause-blocking is unaffected.
    expect(getWaveReadiness().nextWaveReady).toBe(true);
    startWave();
    expect(getCurrentWave()).toBe(0);
  });

  it("holds wave 1 until the comet reveal has settled on the ground", () => {
    const run = getLevelRun();
    // The comet struck at sim time 1.0. The reveal settles 1.3s after the
    // impact (the portal's 1.0s rise + a 0.3s buffer), i.e. at sim time 2.3.
    setCometReveal({
      run,
      phase: "revealed",
      revealedAt: 1.0,
    });

    // Before the settle time elapses, wave 1 cannot start, though
    // `nextWaveReady` stays true (pause-blocking is independent of the reveal).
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
    // A reveal left over from an earlier level (a different run id) must not
    // hold the current level's wave 1: it belongs to a level that is no
    // longer loaded.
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
    // Clears the first (single-enemy) wave and lets the 0.45s completion
    // budget (0.3s delay + the last-enemy slow-mo beat) run, which opens the
    // upgrade gate.
    const clearWave1AndOpenGate = () => {
      startWave();
      tick(1); // the single enemy spawns
      enemyActions(testWorld).removeEnemy(1, false);
      tick(1.5); // the clear is observed here (clearedAt = 1.5)
      tick(2); // 0.45s completion budget elapses → gate opens
    };

    it("offers the Unstoppable upgrade only when a slow tower is placed", () => {
      useGameStore.setState({
        enemyUpgrades: {
          swift: swiftUpgrade,
          slowResistance: slowResistanceUpgrade,
        } as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      });
      // The simulation reads the catalog from the world, so the fixture
      // republishes it after the store change (the config is a parameter now).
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
      // A slow tower as an ECS entity: the wave system's gate reads the
      // world, not the store mirror.
      towerActions(testWorld).spawnTower(100, "slow", 0, 0, 0, 0);

      spawnLevelPlan([
        {
          totalEnemies: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
        {
          totalEnemies: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
      ]);

      clearWave1AndOpenGate();

      // The gate is a view concern now: the system raises an
      // `upgradeGateRequest` receipt carrying the catalog (the Unstoppable
      // option pre-filtered — it only counters a placed slow tower).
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
      // The simulation reads the catalog from the world, so the fixture
      // republishes it after the store change (the config is a parameter now).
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
      // No tower entity in the world (the `beforeEach` cleared them).

      spawnLevelPlan([
        {
          totalEnemies: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
        {
          totalEnemies: 1,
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
      // The simulation reads the catalog from the world, so the fixture
      // republishes it after the store change (the config is a parameter now).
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
      // The receipts are drained by the event sink (which the tests do not
      // run): clear any earlier test's leftovers first.
      for (const entity of testWorld.query(waveClearedPulseReceipt)) {
        entity.destroy();
      }

      spawnLevelPlan([
        {
          totalEnemies: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
        {
          totalEnemies: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        },
      ]);

      expect(countPulseReceipts()).toBe(0);
      clearWave1AndOpenGate();
      // The completion branch re-runs every frame until the budget elapses,
      // so the pulse must fire once per clear, not per frame.
      expect(countPulseReceipts()).toBe(1);
      // The receipt carries the clear's simulation time (the event payload's
      // documented contract).
      const receipt = testWorld.queryFirst(waveClearedPulseReceipt)!;
      expect(receipt.get(waveClearedPulseReceipt)!.clearedAt).toBeGreaterThan(
        0
      );

      // The second wave gets its own beat when it clears.
      startWave();
      tick(2); // enemy 2 spawns
      enemyActions(testWorld).removeEnemy(2, false);
      tick(2.5); // the clear is observed → pulse 2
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
      tick(0); // the initial build phase prebuilds wave 1's queue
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
      // The same three entities survive (reused, not rebuilt).
      expect(after).toEqual(prebuilt);
    });

    it("rebuilds when the upgrade stack changes during the build phase", () => {
      useGameStore.setState({
        enemyUpgrades: { armored: armoredUpgrade } as never,
      });
      tick(0); // prebuild wave 1 with the empty stack
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      // The player picks an upgrade in a reopened gate: the stack key
      // changes, so the queue is rebuilt with the final stack.
      upgradeActions(testWorld).pickUpgrade("armored");
      tick(0.1); // build phase re-runs the (re)build
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      // The rebuilt queue carries the new stack key on every spawn.
      let key = "";
      testWorld.query(IsPendingSpawn, PendingSpawn).readEach(([data]) => {
        key = data.stackKey;
      });
      expect(key).toBe("armored");
    });

    it("cascades pending-spawn teardown to the portals (autoDestroy)", () => {
      startWave();
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(3);
      // Run teardown destroys the portals; their queued spawns follow
      // (`SpawnsFrom` autoDestroy: "orphan").
      portalActions(testWorld).clearPortals();
      expect(testWorld.query(IsPendingSpawn)).toHaveLength(0);
    });
  });

  describe("boss waves", () => {
    // Advances the wave counter up to `targetWave` (1-based): repeatedly
    // clears the field, lets the completion delay (0.3s from wave start) run,
    // and starts the next wave. Each call ends with the target wave's first
    // spawn done (the boss, at t=0).
    const reachWave = (targetWave: number, baseTime: number) => {
      let time = baseTime;
      while (getCurrentWave() < targetWave) {
        for (const e of getEnemySnapshots(testWorld)) {
          enemyActions(testWorld).removeEnemy(e.id, false);
        }
        time += 1; // > 0.3s past the current wave's start, so it completes
        tick(time);
        startWave();
        time += 0.05;
      }
      // Two ticks spawn the boss (order 0, delay 0) and the regular enemy
      // (order 1, delay 0.5) — the spawn loop emits one enemy per tick.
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
          totalEnemies: 1,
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
          totalEnemies: 1,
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
          totalEnemies: 1,
          enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
        })),
        colossusBoss
      );
      // Armored I: +50% HP. The boss's 1000 base HP becomes 1500.
      useGameStore.setState({
        enemyUpgrades: { armored: armoredUpgrade } as never,
      });
      // The simulation reads the catalog from the world, so the fixture
      // republishes it after the store change (the config is a parameter now).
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
      upgradeActions(testWorld).pickUpgrade("armored");

      reachWave(4, 1);
      const boss = getBossState();
      expect(boss!.health).toBe(1500);
      expect(boss!.maxHealth).toBe(1500);
      expect(boss!.upgrades).toEqual(["armored"]);
    });
  });
});
