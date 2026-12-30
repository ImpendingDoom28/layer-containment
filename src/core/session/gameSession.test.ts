import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnyPlayableLevelId } from "../../constants/playableLevels";
import * as difficultyConfig from "../configs/difficultyConfig";
import type { LevelConfigData } from "../configs/levelConfig";
import { worldBaseActions } from "../ecs/actions/baseActions";
import { effectActions } from "../ecs/actions/effectActions";
import { enemyActions } from "../ecs/actions/enemyActions";
import { projectileActions } from "../ecs/actions/projectileActions";
import { portalActions } from "../ecs/actions/portalActions";
import { runActions } from "../ecs/actions/runActions";
import { statsActions } from "../ecs/actions/statsActions";
import { waveActions } from "../ecs/actions/waveActions";
import { getEnemySnapshots } from "../ecs/selectors/enemySnapshots";
import { getLevel } from "../ecs/selectors/level";
import { isBase } from "../ecs/traits/base";
import { damageRequest } from "../ecs/traits/damage";
import { IsEffect, spawnEffectRequest } from "../ecs/traits/effect";
import { IsRun, requestWin, UpgradeStack } from "../ecs/traits/gameRun";
import { Money } from "../ecs/traits/money";
import { IsPendingSpawn, PendingSpawn, SpawnQueue } from "../ecs/traits/wave";
import { WaveCounter } from "../ecs/traits/runProgress";
import { HealthInfo } from "../ecs/traits/health";
import { IsTower } from "../ecs/traits/tower";
import { IsProjectile } from "../ecs/traits/projectile";
import {
  IsStats,
  KillsByTowerType,
  MoneyEarned,
  RunEnded,
  moneyEarnedRequest,
} from "../ecs/traits/stats";
import {
  waveStartedReceipt,
  waveClearedPulseReceipt,
  enemyDiscoveredReceipt,
} from "../ecs/traits/event";
import { getBeatenLevelIndex } from "../levelProgression";
import { useSaveStore } from "../stores/useSaveStore";
import { testWorld } from "../ecs/world";
import { getGameplayEntityIds } from "../ecs/gameplayEntityIds";
import { useGameStore } from "../stores/useGameStore";
import { useLevelStore } from "../stores/useLevelStore";
import { GameEvent } from "../types/enums/events";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  Tower,
  TowerConfig,
} from "../types/game";
import { gameEvents } from "../../utils/eventEmitter";
import { createGameSession } from "./gameSession";
import type { SimulationFrame } from "./types";

// `startRun` loads the difficulty config; the test serves the real file.
const rawDifficultyConfig = readFileSync(
  "public/configs/difficulty.json",
  "utf-8"
);

vi.stubGlobal("fetch", async (url: string): Promise<Response> => {
  if (String(url) === "/configs/difficulty.json") {
    return {
      ok: true,
      statusText: "OK",
      json: async () => JSON.parse(rawDifficultyConfig),
    } as Response;
  }
  throw new Error(`Unexpected fetch: ${url}`);
});

const basicEnemy: EnemyConfig = {
  id: "basic",
  name: "Basic",
  health: 10,
  speed: 1,
  reward: 2,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  description: "",
};

const basicTower: TowerConfig = {
  id: "basic",
  name: "Basic",
  cost: 10,
  damage: 10,
  range: 2,
  fireRate: 1,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 5,
  color: "#fff",
  description: "",
  model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
  muzzle: {
    turretNode: "Azimuth",
    barrelNode: "Elevation",
    muzzle: { x: 0, y: 0.3731, z: 1.071 },
  },
};

const makeLevel = (
  startingHealth = 37,
  startingMoney = 100,
  towers: LevelConfigData["towers"] = []
): LevelConfigData => ({
  name: "Test",
  label: "Test",
  description: "",
  startingHealth,
  startingMoney,
  gridSize: 8,
  waters: [],
  canyons: [],
  pathWaypoints: [
    [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
    ],
  ],
  waveConfigs: [
    {
      totalEnemies: 1,
      enemies: [{ type: "basic", count: 1, spawnInterval: 0.5 }],
    },
  ],
  buildings: [],
  towers,
  enemies: [],
  projectiles: [],
  quests: [],
  enemyWeights: null,
});

const frame: SimulationFrame = {
  deltaSeconds: 0.05,
  simulationTimeSeconds: 1,
  canResolveGameplay: true,
};

const makeSession = (
  loadLevel = async (_levelId: AnyPlayableLevelId) => makeLevel()
) => {
  const session = createGameSession({
    world: testWorld,
    loadLevel,
  });
  return { session, towerIds: getGameplayEntityIds(testWorld).tower };
};

const clearWorld = () => {
  enemyActions(testWorld).clearAllEnemies();
  projectileActions(testWorld).clearProjectiles();
  worldBaseActions(testWorld).removeBase();
  statsActions(testWorld).endRunStats();
  // Clear the portals first (their `SpawnsFrom` spawns cascade), mirroring
  // the session's `clearRunState`.
  runActions(testWorld).endRun();
  portalActions(testWorld).clearPortals();
  waveActions(testWorld).resetWaveState();
  for (const entity of testWorld.query(IsEffect)) entity.destroy();
  for (const entity of testWorld.query(spawnEffectRequest)) entity.destroy();
};

beforeEach(() => {
  clearWorld();
  useLevelStore.getState().resetLevelState(testWorld);
  useGameStore.setState({
    gameStatus: "menu",
    isGameConfigLoaded: true,
    isPageVisible: true,
    tileSize: 1,
    pathWidth: 1,
    towerHeight: 1,
    enemyTypes: { basic: basicEnemy } as Record<EnemyType, EnemyConfig>,
    towerTypes: { basic: basicTower } as Record<Tower["type"], TowerConfig>,
    enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
  });
});

afterEach(() => {
  clearWorld();
  vi.restoreAllMocks();
});

describe("createGameSession lifecycle", () => {
  it("replays the wave queue on seeded restart independently of cosmetic randomness", async () => {
    const level = makeLevel();
    level.waveConfigs = [
      {
        totalEnemies: 16,
        enemies: [
          { type: "basic", count: 8, spawnInterval: 0.5 },
          { type: "fast", count: 8, spawnInterval: 0.3 },
        ],
      },
    ];
    const { session } = makeSession(async () => level);
    const pendingQueue = () =>
      Array.from(testWorld.query(IsPendingSpawn, PendingSpawn, SpawnQueue))
        .map((entity) => ({
          type: entity.get(PendingSpawn)!.type,
          ...entity.get(SpawnQueue)!,
        }))
        .sort((a, b) => a.order - b.order);

    await session.startRun("level_1", 0);
    session.startWave();
    const first = pendingQueue();
    expect(first).toHaveLength(16);
    for (let i = 0; i < 20; i++) Math.random();

    await session.restartRun();
    session.startWave();
    expect(pendingQueue()).toEqual(first);

    await session.startRun("level_1", 1);
    session.startWave();
    expect(pendingQueue()).not.toEqual(first);
    session.endRun();
  });

  it.each(["difficulty", "config", "initialization"])(
    "recovers from %s failure and allows retry",
    async (failure) => {
      const difficulty = vi
        .spyOn(difficultyConfig, "loadDifficultyConfig")
        .mockResolvedValue(JSON.parse(rawDifficultyConfig));
      const { session } = makeSession();
      if (failure === "difficulty")
        difficulty.mockRejectedValueOnce(new Error("offline difficulty"));
      if (failure === "config") useGameStore.setState({ tileSize: 0 });
      if (failure === "initialization") {
        vi.spyOn(
          useLevelStore.getState(),
          "initializeLevelState"
        ).mockImplementationOnce(() => {
          throw new Error("initialization failed");
        });
      }
      await expect(session.startRun("level_1")).rejects.toThrow();
      expect(session.isRunStarting).toBe(false);
      expect(useGameStore.getState().gameStatus).toBe("menu");
      expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
      expect(testWorld.queryFirst(IsRun)).toBeUndefined();
      expect(testWorld.queryFirst(isBase)).toBeUndefined();
      useGameStore.setState({
        tileSize: 1,
        isGameConfigLoaded: true,
        enemyTypes: { basic: basicEnemy } as Record<EnemyType, EnemyConfig>,
        enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      });
      await expect(session.startRun("level_1")).resolves.toBe(true);
      session.dispose();
    }
  );

  it.each(["resolve", "reject"])(
    "ignores a stale difficulty %s after a newer run starts",
    async (outcome) => {
      let resolve!: (value: difficultyConfig.DifficultyConfigs) => void;
      let reject!: (error: Error) => void;
      const difficulty = vi.spyOn(difficultyConfig, "loadDifficultyConfig");
      difficulty.mockImplementationOnce(
        () =>
          new Promise((yes, no) => {
            resolve = yes;
            reject = no;
          })
      );
      difficulty.mockResolvedValue(JSON.parse(rawDifficultyConfig));
      const { session } = makeSession();
      const first = session.startRun("level_1");
      await vi.waitFor(() => expect(difficulty).toHaveBeenCalledTimes(1));
      await expect(session.startRun("level_2")).resolves.toBe(true);
      const base = testWorld.queryFirst(isBase);
      if (outcome === "resolve") resolve(JSON.parse(rawDifficultyConfig));
      else reject(new Error("old offline failure"));
      await expect(first).resolves.toBe(false);
      expect(testWorld.queryFirst(isBase)).toBe(base);
      expect(useGameStore.getState().gameStatus).toBe("playing");
      expect(session.isRunStarting).toBe(false);
      session.dispose();
    }
  );

  it("starts a fully initialized run through one boundary", async () => {
    const { session } = makeSession();

    await expect(session.startRun("level_1")).resolves.toBe(true);

    expect(useGameStore.getState().gameStatus).toBe("playing");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(true);
    expect(testWorld.queryFirst(IsRun)?.get(Money)?.balance).toBe(100);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)).toMatchObject({
      currentHealth: 37,
      maxHealth: 37,
    });
    expect(testWorld.queryFirst(IsStats)).toBeDefined();

    session.startWave();
    session.tick(frame);
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
  });

  it("starts the tower id counter past the level's pre-placed towers", async () => {
    const level = makeLevel(37, 100, [
      { id: 1, type: "basic", gridX: 1, gridZ: 1, x: -3, z: -3 },
      { id: 2, type: "basic", gridX: 2, gridZ: 1, x: -2, z: -3 },
    ]);
    const { session, towerIds } = makeSession(async () => level);

    await session.startRun("level_1");

    expect(testWorld.query(IsTower)).toHaveLength(2);
    // The counter must be pushed past the pre-placed towers' max.
    expect(towerIds.getNextId()).toBe(3);
  });

  it("restarts every run-owned store and runtime system", async () => {
    const { session } = makeSession();
    await session.startRun("level_1");
    session.startWave();
    session.tick(frame);
    const firstRunEnemyId = getEnemySnapshots(testWorld)[0].id;

    projectileActions(testWorld).spawnProjectile({
      id: 999,
      towerId: 1,
      towerType: "basic",
      projectileType: "single",
      startX: 0,
      startY: 0,
      startZ: 0,
      targetX: 1,
      targetY: 0,
      targetZ: 0,
      targetId: 1,
      damage: 1,
      speed: 1,
      range: 1,
      color: "#fff",
    });
    expect(testWorld.query(IsProjectile)).toHaveLength(1);

    effectActions(testWorld).spawnEffect([0, 0, 0], "#fff", "spawn");
    effectActions(testWorld).requestSpawnEffect([0, 0, 0], "#fff", "end");
    testWorld.spawn(moneyEarnedRequest({ amount: 9 }));
    const runEntity = testWorld.queryFirst(IsRun);
    runEntity?.set(UpgradeStack, ["armored"]);

    await session.restartRun();

    expect(testWorld.query(IsProjectile)).toHaveLength(0);
    expect(getEnemySnapshots(testWorld)).toHaveLength(0);
    expect(testWorld.query(IsEffect)).toHaveLength(0);
    expect(testWorld.query(spawnEffectRequest)).toHaveLength(0);
    expect(testWorld.query(moneyEarnedRequest)).toHaveLength(0);
    expect(testWorld.queryFirst(IsRun)?.get(UpgradeStack)).toEqual([]);
    expect(
      testWorld.queryFirst(IsRun)?.get(WaveCounter)?.currentWave ?? 0
    ).toBe(0);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)).toMatchObject({
      currentHealth: 37,
    });

    session.startWave();
    session.tick(frame);
    expect(getEnemySnapshots(testWorld)[0].id).toBe(firstRunEnemyId);
  });

  it("sweeps the previous run's pending receipts at the run boundary", async () => {
    // A boundary crossed before the next tick must not leak pending receipts
    // into the fresh run.
    const { session } = makeSession();
    await session.startRun("level_1");
    session.startWave();
    expect(testWorld.query(waveStartedReceipt)).toHaveLength(1);

    testWorld.spawn(waveClearedPulseReceipt({ clearedAt: 12 }));
    testWorld.spawn(enemyDiscoveredReceipt({ enemyType: "phantom" }));
    await session.restartRun();
    expect(testWorld.query(waveClearedPulseReceipt)).toHaveLength(0);
    expect(testWorld.query(enemyDiscoveredReceipt)).toHaveLength(0);
    expect(testWorld.query(waveStartedReceipt)).toHaveLength(0);
  });

  it("endRun tears down the run but not terminal stats before then", async () => {
    const { session } = makeSession();
    await session.startRun("level_1");
    statsActions(testWorld).markRunEnded();
    expect(testWorld.queryFirst(IsStats)).toBeDefined();

    session.endRun();

    expect(useGameStore.getState().gameStatus).toBe("menu");
    expect(useGameStore.getState().isGameConfigLoaded).toBe(false);
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(IsStats)).toBeUndefined();
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("mounts the run (playing status) before the level load settles", async () => {
    let resolveLevel!: (level: LevelConfigData) => void;
    const { session } = makeSession(
      () =>
        new Promise((resolve) => {
          resolveLevel = resolve;
        })
    );

    const starting = session.startRun("level_1");

    // The scene mounts on "playing" while the level store is still reset.
    expect(session.isRunStarting).toBe(true);
    expect(useGameStore.getState().gameStatus).toBe("playing");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();

    resolveLevel(makeLevel());
    await starting;

    expect(session.isRunStarting).toBe(false);
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(true);
    expect(getLevel(testWorld)?.gridSize).toBe(8);
    expect(testWorld.queryFirst(isBase)).toBeDefined();
  });

  it("returns to the menu when the level load fails after the run started", async () => {
    const { session } = makeSession(() =>
      Promise.reject(new Error("level fetch failed"))
    );

    await expect(session.startRun("level_1")).rejects.toThrow(
      "level fetch failed"
    );

    expect(session.isRunStarting).toBe(false);
    expect(useGameStore.getState().gameStatus).toBe("menu");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("ignores a level load that resolves after the session was disposed", async () => {
    let resolveLevel!: (level: LevelConfigData) => void;
    const { session } = makeSession(
      () =>
        new Promise((resolve) => {
          resolveLevel = resolve;
        })
    );

    const starting = session.startRun("level_1");
    session.dispose();
    resolveLevel(makeLevel());
    await expect(starting).resolves.toBe(false);

    // The stale load must not populate the level after disposal.
    expect(session.isRunStarting).toBe(false);
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("reports that an unapplied restart left no base behind", async () => {
    const { session } = makeSession();

    await expect(session.restartRun()).resolves.toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("ignores a stale level load after a newer selection", async () => {
    let resolveFirst!: (level: LevelConfigData) => void;
    let resolveSecond!: (level: LevelConfigData) => void;
    const { session } = makeSession((levelId) =>
      levelId === "level_1"
        ? new Promise((resolve) => {
            resolveFirst = resolve;
          })
        : new Promise((resolve) => {
            resolveSecond = resolve;
          })
    );

    const first = session.startRun("level_1");
    const second = session.startRun("level_2");
    resolveSecond(makeLevel(22, 200));
    await second;
    resolveFirst(makeLevel(11, 50));
    await first;

    expect(testWorld.queryFirst(IsRun)?.get(Money)?.balance).toBe(200);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)).toMatchObject({
      currentHealth: 22,
      maxHealth: 22,
    });
  });
});

describe("createGameSession pipeline integration", () => {
  it("folds terminal receipts and clears RunEnded in the same tick", async () => {
    const { session } = makeSession();
    await session.startRun("level_1");
    testWorld.spawn(moneyEarnedRequest({ amount: 5 }));
    statsActions(testWorld).markRunEnded();

    session.tick(frame);

    expect(testWorld.queryFirst(IsStats)?.get(MoneyEarned)).toEqual({
      total: 5,
    });
    expect(testWorld.queryFirst(moneyEarnedRequest)).toBeUndefined();
    expect(testWorld.queryFirst(IsStats, RunEnded)).toBeUndefined();
  });

  it("resolves the final wave's win in the same tick it is raised", async () => {
    const { session } = makeSession();
    const gameWon: unknown[] = [];
    const offWin = gameEvents.on(GameEvent.GAME_WON, (data) =>
      gameWon.push(data)
    );
    await session.startRun("level_1");
    session.startWave();
    session.tick(frame); // the single enemy spawns

    enemyActions(testWorld).removeEnemy(
      getEnemySnapshots(testWorld)[0].id,
      false
    );
    session.tick({ ...frame, simulationTimeSeconds: 1.4 }); // clear observed
    session.tick({ ...frame, simulationTimeSeconds: 2 });
    offWin();

    expect(useGameStore.getState().gameStatus).toBe("won");
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false); // consumed by the win system
    expect(testWorld.queryFirst(IsStats, RunEnded)).toBeUndefined(); // run end flushed the terminal tag
    // No tower hit, so no kill is attributed.
    const killsByTowerType = testWorld
      .queryFirst(IsStats)
      ?.get(KillsByTowerType);
    expect(killsByTowerType).toEqual({});
    expect(gameWon).toEqual([{ gameWonType: "win" }]);
  });

  it("applies base damage before raising defeat for the next pass", async () => {
    const { session } = makeSession();
    await session.startRun("level_1");
    testWorld.queryFirst(isBase)!.add(damageRequest({ amount: 37 }));

    session.tick(frame);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)?.currentHealth).toBe(
      0
    );
    expect(useGameStore.getState().gameStatus).toBe("playing");

    session.tick({ ...frame, simulationTimeSeconds: 2 });
    expect(useGameStore.getState().gameStatus).toBe("gameOver");
    expect(testWorld.queryFirst(IsStats)).toBeDefined();
  });
});

describe("createGameSession level progression", () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          map.set(key, value);
        },
        removeItem: (key: string) => {
          map.delete(key);
        },
      },
      configurable: true,
      writable: true,
    });
    // The save store keeps its state in memory; reset it so each test starts
    // from a fresh save file, then activate a profile (progress is per-slot,
    // so an active slot is required for the beaten record to advance).
    useSaveStore.getState().resetSave();
    useSaveStore.getState().createProfile("normal");
  });

  it("marks the level beaten on a win", async () => {
    // level_2 (index 1) distinguishes "completed" from the empty state (-1).
    const { session } = makeSession();
    await session.startRun("level_2");
    expect(getBeatenLevelIndex()).toBe(-1); // unchanged before any progress
    session.startWave();
    session.tick(frame); // the single enemy spawns

    enemyActions(testWorld).removeEnemy(
      getEnemySnapshots(testWorld)[0].id,
      false
    );
    session.tick({ ...frame, simulationTimeSeconds: 1.4 });
    session.tick({ ...frame, simulationTimeSeconds: 2 });

    expect(useGameStore.getState().gameStatus).toBe("won");
    expect(getBeatenLevelIndex()).toBe(1);
  });

  it("does not mark the level beaten on a defeat", async () => {
    const { session } = makeSession();
    await session.startRun("level_2");
    testWorld.queryFirst(isBase)!.add(damageRequest({ amount: 37 }));

    session.tick(frame);
    session.tick({ ...frame, simulationTimeSeconds: 2 });

    expect(useGameStore.getState().gameStatus).toBe("gameOver");
    expect(getBeatenLevelIndex()).toBe(-1);
  });

  it("does not mark the level beaten on the first tick of a run", async () => {
    // The record must not advance before the win actually resolves.
    const { session } = makeSession();
    await session.startRun("level_2");
    session.tick(frame);
    session.tick({ ...frame, simulationTimeSeconds: 2 });
    expect(getBeatenLevelIndex()).toBe(-1);
  });
});
