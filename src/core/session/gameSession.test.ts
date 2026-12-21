import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnyPlayableLevelId } from "../../constants/playableLevels";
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
import { waveStartedReceipt } from "../ecs/traits/event";
import { getBeatenLevelIndex } from "../levelProgression";
import { testWorld } from "../ecs/world";
import { createIdCounter } from "../hooks/utils/useNextId";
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

// The session's `startRun` loads the difficulty config (a shared in-flight
// promise), so the test serves the real file like the app serves it.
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
  const towerIds = createIdCounter();
  const enemyIds = createIdCounter();
  const projectileIds = createIdCounter();
  const session = createGameSession({
    world: testWorld,
    getNextTowerId: towerIds.getNextId,
    ensureTowerIdAtLeast: towerIds.ensureAtLeast,
    getNextEnemyId: enemyIds.getNextId,
    ensureEnemyIdAtLeast: enemyIds.ensureAtLeast,
    getNextProjectileId: projectileIds.getNextId,
    ensureProjectileIdAtLeast: projectileIds.ensureAtLeast,
    loadLevel,
  });
  return { session, enemyIds, towerIds, projectileIds };
};

const clearWorld = () => {
  enemyActions(testWorld).clearAllEnemies();
  projectileActions(testWorld).clearProjectiles();
  worldBaseActions(testWorld).removeBase();
  statsActions(testWorld).endRunStats();
  // The wave system's per-run entities (the IsRun, the IsWave, the pending
  // spawns, the portals) leak across tests on the shared `testWorld` too:
  // clear the portals first (their `SpawnsFrom` spawns cascade), then sweep
  // the rest — mirroring the session's `clearRunState`.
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

afterEach(clearWorld);

describe("createGameSession lifecycle", () => {
  it("starts a fully initialized run through one boundary", async () => {
    const { session } = makeSession();

    await expect(session.startRun("level_1")).resolves.toBe(true);

    expect(useGameStore.getState().gameStatus).toBe("playing");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(true);
    // The run's money balance lives on the `IsRun` entity now (the level
    // store no longer mirrors it).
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

    // The level's pre-placed towers land on the session's world (testWorld)
    // alongside the run's enemies.
    expect(testWorld.query(IsTower)).toHaveLength(2);
    // The run reset the shared counter to 1, then the level's two pre-placed
    // towers must have pushed it past their max — the first player-placed
    // tower is id 3, not 1 (which would collide with the pre-placed tower).
    expect(towerIds.getNextId()).toBe(3);
  });

  it("restarts every run-owned store and runtime system", async () => {
    const { session } = makeSession();
    await session.startRun("level_1");
    session.startWave();
    session.tick(frame);
    const firstRunEnemyId = getEnemySnapshots(testWorld)[0].id;

    // A projectile in flight when the run restarts: the restart must tear the
    // projectile entities down with the run.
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
    // The run's upgrade pick stack rides the run entity now: seed a pick so
    // the restart must tear it down with the run.
    const runEntity = testWorld.queryFirst(IsRun);
    runEntity?.set(UpgradeStack, ["armored"]);

    await session.restartRun();

    expect(testWorld.query(IsProjectile)).toHaveLength(0);
    expect(getEnemySnapshots(testWorld)).toHaveLength(0);
    expect(testWorld.query(IsEffect)).toHaveLength(0);
    expect(testWorld.query(spawnEffectRequest)).toHaveLength(0);
    expect(testWorld.query(moneyEarnedRequest)).toHaveLength(0);
    // A fresh run's stack is empty (the old run's pick died with its entity).
    expect(testWorld.queryFirst(IsRun)?.get(UpgradeStack)).toEqual([]);
    // The run's wave counter lives on the `IsRun` entity now (the wave
    // system and the wave actions read/write it from the world).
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
    // The sink drains receipts only at the end of a tick, so a boundary
    // crossed before the next tick (startWave -> restartRun) must not leak
    // the pending receipts into the fresh run: the new run's first fold would
    // count them as its own (wavesStarted 1 while currentWave 0).
    const { session } = makeSession();
    await session.startRun("level_1");
    session.startWave();
    expect(testWorld.query(waveStartedReceipt)).toHaveLength(1);

    await session.restartRun();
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

    // The scene/camera mount on "playing", and they must mount while the level
    // store is still reset so the camera's first frames see the same framing
    // as before the session refactor.
    expect(session.isRunStarting).toBe(true);
    expect(useGameStore.getState().gameStatus).toBe("playing");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();

    resolveLevel(makeLevel());
    await starting;

    expect(session.isRunStarting).toBe(false);
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(true);
    // The level's statics live on the world's `IsLevel` entity now (the store
    // keeps no mirror), so the load's grid size is read off the entity.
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

    // The stale load must not populate the level after disposal (e.g. the
    // page was unmounted mid-start), and the caller can tell the run was not
    // applied so it skips run-specific follow-up (e.g. a stress base).
    expect(session.isRunStarting).toBe(false);
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("reports that an unapplied restart left no base behind", async () => {
    const { session } = makeSession();

    // No run has started, so a restart cannot apply one.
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

    // The wave clears when its only enemy is gone.
    enemyActions(testWorld).removeEnemy(
      getEnemySnapshots(testWorld)[0].id,
      false
    );
    session.tick({ ...frame, simulationTimeSeconds: 1.4 }); // clear observed
    session.tick({ ...frame, simulationTimeSeconds: 2 });
    offWin();

    // The wave system raised `requestWin` and the pipeline resolved it in the
    // very same pass: the status flipped, the run's terminal stats were
    // marked ended, and `GAME_WON` fired — a no-op `runWinSystem` would leave
    // the status "playing" and the request still on the run entity.
    expect(useGameStore.getState().gameStatus).toBe("won");
    expect(testWorld.queryFirst(IsRun)?.has(requestWin)).toBe(false); // consumed by the win system
    expect(testWorld.queryFirst(IsStats, RunEnded)).toBeUndefined(); // run end flushed the terminal tag
    // The kill total is derived from the stats entity's per-tower-type
    // breakdown (the old store mirror is gone). This enemy was removed by a
    // direct `removeEnemy` (no tower hit), so no kill is attributed — the
    // end screen's count tracks tower-attributed kills only.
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
  });

  it("marks the level beaten on a win", async () => {
    // A level above the default index (level_2 = registry index 1): the
    // assertion distinguishes "completed" from the empty-storage state (-1),
    // which a level_1 (index 0) run could not.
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
    // The build-phase run is "playing" with no win request: the record must
    // not advance before the win actually resolves (a run started above the
    // stored index must not unlock anything on its first tick).
    const { session } = makeSession();
    await session.startRun("level_2");
    session.tick(frame);
    session.tick({ ...frame, simulationTimeSeconds: 2 });
    expect(getBeatenLevelIndex()).toBe(-1);
  });
});
