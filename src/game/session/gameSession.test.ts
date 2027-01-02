import { makeLevel } from "../../testing/level";
import { getRunStatus } from "../ecs/selectors/runStatus";
import { runActions } from "../ecs/actions/runActions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as difficultyConfig from "../configs/difficultyConfig";
import type { LevelConfigData } from "../configs/levelConfig";
import {
  COMET_FLIGHT_DURATION_S,
  PORTAL_REVEAL_DURATION_S,
} from "../constants/cometReveal";
import { effectActions } from "../ecs/actions/effectActions";
import { enemyActions } from "../ecs/actions/enemyActions";
import { projectileActions } from "../ecs/actions/projectileActions";
import { statsActions } from "../ecs/actions/statsActions";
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
import { getBeatenLevelIndex } from "../../app/persistence/levelProgression";
import { useSaveStore } from "../../app/stores/useSaveStore";
import { useGameStore } from "../../app/stores/useGameStore";
import { useLevelStore } from "../../app/stores/useLevelStore";
import { GameEvent } from "../types/enums/events";
import { gameEvents } from "../../shared/eventEmitter";
import type { GameSession, SimulationFrame } from "./types";

import {
  rawDifficultyConfig,
  makeSession,
} from "../../testing/session";
const frame: SimulationFrame = {
  deltaSeconds: 0.05,
  simulationTimeSeconds: 1,
  canResolveGameplay: true,
};

const settleReveal = (session: GameSession) => {
  const settledAt = COMET_FLIGHT_DURATION_S + PORTAL_REVEAL_DURATION_S + 0.4;
  for (const viewTimeSeconds of [0, settledAt])
    session.tick({
      ...frame,
      simulationTimeSeconds: 0,
      deltaSeconds: 0,
      viewTimeSeconds,
    });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createGameSession lifecycle", () => {
  it("replays the wave queue on seeded restart independently of cosmetic randomness", async () => {
    const level = makeLevel();
    level.waveConfigs = [
      {
        spawnCap: 16,
        enemies: [
          { type: "basic", count: 8, spawnInterval: 0.5 },
          { type: "fast", count: 8, spawnInterval: 0.3 },
        ],
      },
    ];
    const { session, world: testWorld } = makeSession(async () => level);
    const pendingQueue = () =>
      Array.from(testWorld.query(IsPendingSpawn, PendingSpawn, SpawnQueue))
        .map((entity) => ({
          type: entity.get(PendingSpawn)!.type,
          ...entity.get(SpawnQueue)!,
        }))
        .sort((a, b) => a.order - b.order);

    await session.startRun("level_1", 0);
    settleReveal(session);
    session.startWave();
    const first = pendingQueue();
    expect(first).toHaveLength(16);
    for (let i = 0; i < 20; i++) Math.random();

    await session.restartRun();
    settleReveal(session);
    session.startWave();
    expect(pendingQueue()).toEqual(first);

    await session.startRun("level_1", 1);
    settleReveal(session);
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
      const { session, world: testWorld } = makeSession();
      const config = useGameStore.getState();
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
      expect(getRunStatus(testWorld)).toBe("menu");
      expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
      expect(testWorld.queryFirst(IsRun)).toBeUndefined();
      expect(testWorld.queryFirst(isBase)).toBeUndefined();
      useGameStore.setState(config);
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
      const { session, world: testWorld } = makeSession();
      const first = session.startRun("level_1");
      await vi.waitFor(() => expect(difficulty).toHaveBeenCalledTimes(1));
      await expect(session.startRun("level_2")).resolves.toBe(true);
      const base = testWorld.queryFirst(isBase);
      if (outcome === "resolve") resolve(JSON.parse(rawDifficultyConfig));
      else reject(new Error("old offline failure"));
      await expect(first).resolves.toBe(false);
      expect(testWorld.queryFirst(isBase)).toBe(base);
      expect(getRunStatus(testWorld)).toBe("playing");
      expect(session.isRunStarting).toBe(false);
      session.dispose();
    }
  );

  it("starts a fully initialized run through one boundary", async () => {
    const { session, world: testWorld } = makeSession();

    await expect(session.startRun("level_1")).resolves.toBe(true);

    expect(getRunStatus(testWorld)).toBe("playing");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(true);
    expect(testWorld.queryFirst(IsRun)?.get(Money)?.balance).toBe(100);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)).toMatchObject({
      currentHealth: 37,
      maxHealth: 37,
    });
    expect(testWorld.queryFirst(IsStats)).toBeDefined();

    settleReveal(session);
    session.startWave();
    session.tick(frame);
    expect(getEnemySnapshots(testWorld)).toHaveLength(1);
  });

  it("starts the tower id counter past the level's pre-placed towers", async () => {
    const level = makeLevel(37, 100, [
      { id: 1, type: "basic", gridX: 1, gridZ: 1, x: -3, z: -3 },
      { id: 2, type: "basic", gridX: 2, gridZ: 1, x: -2, z: -3 },
    ]);
    const {
      session,
      towerIds,
      world: testWorld,
    } = makeSession(async () => level);

    await session.startRun("level_1");

    expect(testWorld.query(IsTower)).toHaveLength(2);
    // The counter must be pushed past the pre-placed towers' max.
    expect(towerIds.getNextId()).toBe(3);
  });

  it("restarts every run-owned store and runtime system", async () => {
    const { session, world: testWorld } = makeSession();
    await session.startRun("level_1");
    settleReveal(session);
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

    settleReveal(session);
    session.startWave();
    session.tick(frame);
    expect(getEnemySnapshots(testWorld)[0].id).toBe(firstRunEnemyId);
  });

  it("sweeps the previous run's pending receipts at the run boundary", async () => {
    // A boundary crossed before the next tick must not leak pending receipts
    // into the fresh run.
    const { session, world: testWorld } = makeSession();
    await session.startRun("level_1");
    settleReveal(session);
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
    const { session, world: testWorld } = makeSession();
    await session.startRun("level_1");
    statsActions(testWorld).markRunEnded();
    expect(testWorld.queryFirst(IsStats)).toBeDefined();

    session.endRun();

    expect(getRunStatus(testWorld)).toBe("menu");
    expect(useGameStore.getState().isGameConfigLoaded).toBe(true);
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(IsStats)).toBeUndefined();
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("mounts the run (playing status) before the level load settles", async () => {
    let resolveLevel!: (level: LevelConfigData) => void;
    const { session, world: testWorld } = makeSession(
      () =>
        new Promise((resolve) => {
          resolveLevel = resolve;
        })
    );

    const starting = session.startRun("level_1");

    // The scene mounts on "playing" while the level store is still reset.
    expect(session.isRunStarting).toBe(true);
    expect(getRunStatus(testWorld)).toBe("playing");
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
    const { session, world: testWorld } = makeSession(() =>
      Promise.reject(new Error("level fetch failed"))
    );

    await expect(session.startRun("level_1")).rejects.toThrow(
      "level fetch failed"
    );

    expect(session.isRunStarting).toBe(false);
    expect(getRunStatus(testWorld)).toBe("menu");
    expect(useLevelStore.getState().isLevelConfigLoaded).toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("ignores a level load that resolves after the session was disposed", async () => {
    let resolveLevel!: (level: LevelConfigData) => void;
    const { session, world: testWorld } = makeSession(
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
    const { session, world: testWorld } = makeSession();

    await expect(session.restartRun()).resolves.toBe(false);
    expect(testWorld.queryFirst(isBase)).toBeUndefined();
  });

  it("ignores a stale level load after a newer selection", async () => {
    let resolveFirst!: (level: LevelConfigData) => void;
    let resolveSecond!: (level: LevelConfigData) => void;
    const { session, world: testWorld } = makeSession((levelId) =>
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
    const { session, world: testWorld } = makeSession();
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
    const { session, world: testWorld } = makeSession();
    const gameWon: unknown[] = [];
    const offWin = gameEvents.on(GameEvent.GAME_WON, (data) =>
      gameWon.push(data)
    );
    await session.startRun("level_1");
    settleReveal(session);
    session.startWave();
    session.tick(frame); // the single enemy spawns

    enemyActions(testWorld).removeEnemy(
      getEnemySnapshots(testWorld)[0].id,
      false
    );
    session.tick({ ...frame, simulationTimeSeconds: 1.4 }); // clear observed
    session.tick({ ...frame, simulationTimeSeconds: 2 });
    offWin();

    expect(getRunStatus(testWorld)).toBe("won");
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
    const { session, world: testWorld } = makeSession();
    await session.startRun("level_1");
    testWorld.queryFirst(isBase)!.add(damageRequest({ amount: 37 }));

    session.tick(frame);
    expect(testWorld.queryFirst(isBase)?.get(HealthInfo)?.currentHealth).toBe(
      0
    );
    expect(getRunStatus(testWorld)).toBe("playing");

    session.tick({ ...frame, simulationTimeSeconds: 2 });
    expect(getRunStatus(testWorld)).toBe("gameOver");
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
    const { session, world: testWorld } = makeSession();
    await session.startRun("level_2");
    expect(getBeatenLevelIndex()).toBe(-1); // unchanged before any progress
    settleReveal(session);
    session.startWave();
    session.tick(frame); // the single enemy spawns

    enemyActions(testWorld).removeEnemy(
      getEnemySnapshots(testWorld)[0].id,
      false
    );
    session.tick({ ...frame, simulationTimeSeconds: 1.4 });
    session.tick({ ...frame, simulationTimeSeconds: 2 });

    expect(getRunStatus(testWorld)).toBe("won");
    expect(getBeatenLevelIndex()).toBe(1);
  });

  it("does not mark the level beaten on a defeat", async () => {
    const { session, world: testWorld } = makeSession();
    await session.startRun("level_2");
    testWorld.queryFirst(isBase)!.add(damageRequest({ amount: 37 }));

    session.tick(frame);
    session.tick({ ...frame, simulationTimeSeconds: 2 });

    expect(getRunStatus(testWorld)).toBe("gameOver");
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

it("isolates level content and entity namespaces", () => {
  const level = makeLevel();
  level.pathWaypoints[0].pop();
  expect(makeLevel().pathWaypoints[0]).toHaveLength(2);
  const first = makeSession();
  first.towerIds.ensureAtLeast(50);
  expect(makeSession().towerIds.getNextId()).toBe(1);
});

it("rolls back failed preparation and accepts a fresh run", async () => {
  const { world, session } = makeSession();
  const config = useGameStore.getState();
  useGameStore.setState({ towerTypes: null });
  await expect(session.startRun("level_1")).rejects.toThrow();
  expect(world.query(IsRun)).toHaveLength(0);
  expect(getRunStatus(world)).toBe("menu");
  useGameStore.setState(config);
  expect(await session.startRun("level_1")).toBe(true);
});

it("keeps menu and pause transitions local even while loading", async () => {
  const { world, session } = makeSession();
  const other = makeSession();
  const starting = session.startRun("level_1");
  const actions = runActions(world);
  actions.setRunStatus("gameMenu");
  await starting;
  expect(getRunStatus(world)).toBe("gameMenu");
  for (const status of [
    "playing",
    "paused",
    "gameMenu",
    "paused",
    "playing",
  ] as const) {
    actions.setRunStatus(status);
    expect(getRunStatus(world)).toBe(status);
    expect(getRunStatus(other.world)).toBe("menu");
  }
  session.endRun();
  expect(getRunStatus(world)).toBe("menu");
});

it("holds the first wave through flight, pause and portal rise without a renderer", async () => {
  const { world, session } = makeSession();
  await session.startRun("level_1");
  for (const [time, running] of [
    [0, true],
    [10, false],
    [2.39, true],
    [3.69, true],
    [3.71, true],
  ] as const) {
    session.tick({
      ...frame,
      simulationTimeSeconds: time,
      canResolveGameplay: running,
    });
    session.startWave();
    expect(world.queryFirst(IsRun)?.get(WaveCounter)?.currentWave).toBe(
      time === 3.71 ? 1 : 0
    );
  }
});
