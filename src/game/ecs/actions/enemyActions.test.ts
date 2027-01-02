import { setTestStatus } from "@/testing/status";
import { createWorld } from "koota";

import { seedGameplayRandom } from "../gameplayRandom";
import { describe, expect, it, beforeEach, vi, afterEach } from "vitest";

import { enemyActions } from "./enemyActions";
import { levelActions } from "./levelActions";
import { runActions } from "./runActions";
import { statsActions, sweepStatsReceipts } from "./statsActions";
import { worldBaseActions } from "./baseActions";
import { getEnemySnapshots } from "../selectors/enemySnapshots";
import { EnemyState, IsEnemy, requestEnemyDeath } from "../traits/enemy";
import { isBase } from "../traits/base";
import { GameConfigEnemyTypes } from "../traits/gameConfig";
import { IsLevel, PortalLastEnemyColor } from "../traits/level";
import { FacingDirection } from "../traits/facing";
import { damageRequest } from "../traits/damage";
import { EnemySlow, slowRequest } from "../traits/slow";
import { HealthInfo } from "../traits/health";
import {
  IsStats,
  damageDealtRequest,
  moneyEarnedRequest,
} from "../traits/stats";
import { testWorld } from "../world";
import { splitRequest } from "../traits/split";
import { useGameStore } from "../../../app/stores/useGameStore";
import type { Enemy, EnemyConfig, EnemyType } from "../../types/game";
import { runEnemyDeathSystem } from "../systems/enemyDeathSystem";
import { runEnemySplitSystem } from "../systems/enemySplitSystem";
import { SPLITTER_DEATH_PREBURST_SECONDS } from "../../constants/enemyLocomotion";
import {
  enemyDodgedReceipt,
  enemyKilledReceipt,
  enemyReachedEndReceipt,
} from "../traits/event";
import {
  beginPauseSegment,
  createPauseClock,
  endPauseSegment,
  getEffectiveGameTime,
} from "../../../app/pauseClock";
import { EnemyPhase } from "../traits/phase";
import { runPhaseSystem } from "../systems/phaseSystem";

// The event sink never runs in these tests, so clear receipts between tests.
const clearEventReceipts = (): void => {
  for (const receipt of [
    enemyKilledReceipt,
    enemyDodgedReceipt,
    enemyReachedEndReceipt,
  ]) {
    for (const entity of testWorld.query(receipt)) {
      entity.destroy();
    }
  }
};

const baseEnemy = (id: number, health: number): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health,
  maxHealth: 100,
  speed: 1,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  pathProgress: 0,
  pathIndex: 0,
  x: 0,
  z: 0,
  upgrades: [],
});

const splitterEnemy = (id: number, health: number): Enemy => ({
  id,
  type: "splitter",
  name: "Splitter",
  health,
  maxHealth: health,
  speed: 1.5,
  reward: 18,
  color: "#06b6d4",
  size: 0.45,
  healthLoss: 2,
  pathProgress: 0.4,
  pathIndex: 1,
  x: 3,
  z: 4,
  upgrades: [],
  split: { minChildren: 2, maxChildren: 4 },
});

describe("enemyActions", () => {
  beforeEach(() => {
    enemyActions(testWorld).clearAllEnemies();
    worldBaseActions(testWorld).removeBase();
    clearEventReceipts();
  });

  afterEach(() => {
    worldBaseActions(testWorld).removeBase();
    // Clear stats/run so a leaked run does not change the almanac gate.
    for (const entity of [...testWorld.query(IsStats)]) {
      entity.destroy();
    }
    runActions(testWorld).endRun();
    sweepStatsReceipts(testWorld);
    vi.restoreAllMocks();
    setTestStatus("menu");
    // Drop the level entity the facing tests publish.
    levelActions(testWorld).removeLevelEntity();
  });

  it("spawnEnemy adds entity readable via snapshots", () => {
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));
    const enemies = getEnemySnapshots(testWorld);
    expect(enemies).toHaveLength(1);
    expect(enemies[0].health).toBe(100);
  });

  it("keeps the last spawn color per portal until the level resets", () => {
    const world = createWorld();
    const level = {
      run: 1,
      gridSize: 10,
      radius: 50,
      gridOffset: 0,
      tileSize: 1,
      pathWaypoints: [
        [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
        ],
        [
          { x: 0, y: 0, z: 2 },
          { x: 10, y: 0, z: 2 },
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
    };
    const basic: EnemyConfig = { ...baseEnemy(0, 100), id: "basic" };
    world.add(GameConfigEnemyTypes({ basic } as Record<EnemyType, EnemyConfig>));
    levelActions(world).spawnLevelEntity(level);
    const actions = enemyActions(world);

    actions.spawnLevelEnemy(() => 1, "basic", [], 0);
    actions.spawnLevelEnemy(() => 2, "basic", [], 1, {
      isBoss: true,
      color: "#f90",
    });
    actions.spawnLevelEnemy(() => 3, "basic", [], 0, { color: "#08f" });
    actions.clearAllEnemies();

    const getColors = () => world.queryFirst(IsLevel)?.get(PortalLastEnemyColor);
    expect(getColors()).toEqual({ 0: "#08f", 1: "#f90" });
    levelActions(world).spawnLevelEntity({ ...level, run: 2 });
    expect(getColors()).toEqual({});
  });

  it("sets the initial facing along the path at spawn", () => {
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
      gridSize: 10,
      radius: 50,
      gridOffset: 0,
      tileSize: 1,
      pathWaypoints: [
        [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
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
    const entity = enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));

    const facing = entity.get(FacingDirection)!;
    expect(facing.x).toBeCloseTo(1);
    expect(facing.z).toBeCloseTo(0);
  });

  it("falls back to +x facing when the path is missing", () => {
    const entity = enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));

    const facing = entity.get(FacingDirection)!;
    expect(facing.x).toBeCloseTo(1);
    expect(facing.z).toBeCloseTo(0);
  });

  it("gives split children the path direction at their spawn point", () => {
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
      gridSize: 10,
      radius: 50,
      gridOffset: 0,
      tileSize: 1,
      pathWaypoints: [
        [],
        [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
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
    const actions = enemyActions(testWorld);
    let nextChildId = 100;
    actions.spawnEnemy(splitterEnemy(1, 100));
    actions.damageEnemy(1, 100);
    runEnemyDeathSystem(testWorld, 0);
    runEnemyDeathSystem(testWorld, SPLITTER_DEATH_PREBURST_SECONDS);
    runEnemySplitSystem(testWorld, () => nextChildId++);

    const children = getEnemySnapshots(testWorld);
    expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      const entity = testWorld
        .query(EnemyState)
        .find((e) => e.get(EnemyState)?.id === child.id)!;
      const facing = entity.get(FacingDirection)!;
      expect(facing.x).toBeCloseTo(1);
      expect(facing.z).toBeCloseTo(0);
    }
  });

  it("replaces and destroys an enemy with a colliding ID", () => {
    const actions = enemyActions(testWorld);
    actions.spawnEnemy(baseEnemy(5, 100));
    actions.spawnEnemy(baseEnemy(5, 40));

    const enemies = getEnemySnapshots(testWorld);
    expect(enemies).toHaveLength(1);
    expect(enemies[0]).toMatchObject({ id: 5, health: 40 });
  });

  it("respawns a clean entity: an active slow does not carry across", () => {
    const actions = enemyActions(testWorld);
    const original = actions.spawnEnemy(baseEnemy(5, 100));
    original.add(EnemySlow({ multiplier: 0.5, until: 3 }));

    const replacement = actions.spawnEnemy(baseEnemy(5, 60));
    expect(replacement).not.toBe(original);

    const enemies = getEnemySnapshots(testWorld);
    expect(enemies).toHaveLength(1);
    expect(enemies[0]).toMatchObject({ id: 5, health: 60 });
    expect(replacement.has(EnemySlow)).toBe(false);
  });

  it("damageEnemy reduces health on sequential hits", () => {
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));
    const actions = enemyActions(testWorld);

    actions.damageEnemy(1, 10);
    expect(getEnemySnapshots(testWorld)[0]?.health).toBe(90);

    actions.damageEnemy(1, 10);
    expect(getEnemySnapshots(testWorld)[0]?.health).toBe(80);
  });

  it("removeEnemy destroys entity", () => {
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));
    enemyActions(testWorld).removeEnemy(1, false);
    expect(getEnemySnapshots(testWorld)).toHaveLength(0);
  });

  it("lethal damageEnemy clamps health to 0 and raises requestEnemyDeath without destroying", () => {
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));

    const wasLethal = enemyActions(testWorld).damageEnemy(1, 120);

    expect(wasLethal).toBe(true);
    const snapshot = getEnemySnapshots(testWorld);
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]?.health).toBe(0);
    expect(testWorld.queryFirst(IsEnemy, requestEnemyDeath)).toBeDefined();
  });

  it("removeEnemy with reachedEnd raises damageRequest on the base instead of calling baseActions", () => {
    worldBaseActions(testWorld).spawnBase(20);
    const enemy = baseEnemy(2, 100);
    enemy.healthLoss = 7;
    enemyActions(testWorld).spawnEnemy(enemy);

    const removed = enemyActions(testWorld).removeEnemy(2, true);

    expect(removed).toBe(true);
    expect(getEnemySnapshots(testWorld)).toHaveLength(0);

    const base = testWorld.queryFirst(isBase);
    expect(base).toBeDefined();
    expect(base!.get(damageRequest)).toEqual({ amount: 7 });
    expect(base!.get(HealthInfo)).toEqual({ currentHealth: 20, maxHealth: 20 });
    expect(testWorld.queryFirst(enemyReachedEndReceipt)).toBeDefined();
  });

  it("stores slow expiry in pause-adjusted simulation time", () => {
    const actions = enemyActions(testWorld);
    const clock = createPauseClock();
    actions.spawnEnemy(baseEnemy(1, 100));
    const entity = testWorld.queryFirst(IsEnemy)!;

    const slowStartedAt = getEffectiveGameTime(10, clock);
    actions.slowEnemy(1, 0.4, 2, slowStartedAt);

    beginPauseSegment(clock, 10);
    expect(getEffectiveGameTime(70, clock)).toBe(10);
    expect(entity.get(slowRequest)!.expiresAt).toBeGreaterThan(
      getEffectiveGameTime(70, clock)
    );

    endPauseSegment(clock, 70);
    expect(getEffectiveGameTime(71.99, clock)).toBeLessThan(12);
    expect(getEffectiveGameTime(72, clock)).toBe(12);
    expect(entity.get(slowRequest)!.expiresAt).toBe(12);
  });

  it("scales the slow effect down with slow resistance", () => {
    const actions = enemyActions(testWorld);
    const resisted = actions.spawnEnemy({
      ...baseEnemy(1, 100),
      slowResistance: 0.5,
    });
    const immune = actions.spawnEnemy({
      ...baseEnemy(2, 100),
      slowResistance: 1,
    });

    actions.slowEnemy(1, 0.4, 2, 0);
    actions.slowEnemy(2, 0.4, 2, 0);

    expect(resisted.get(slowRequest)!.multiplier).toBeCloseTo(0.7);
    expect(resisted.get(slowRequest)!.expiresAt).toBe(1);
    expect(immune.has(slowRequest)).toBe(false);
  });

  it("damageEnemy with a source raises a damageDealtRequest with effective damage", () => {
    statsActions(testWorld).startRunStats();
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));

    enemyActions(testWorld).damageEnemy(1, 10, { towerType: "basic" });
    let receipts = testWorld.query(damageDealtRequest);
    expect(receipts).toHaveLength(1);
    expect(receipts[0].get(damageDealtRequest)).toMatchObject({
      towerType: "basic",
      enemyType: "basic",
      amount: 10,
      killed: false,
    });

    enemyActions(testWorld).damageEnemy(1, 999, { towerType: "laser" });
    receipts = testWorld.query(damageDealtRequest);
    expect(receipts).toHaveLength(2);
    expect(receipts[1].get(damageDealtRequest)).toMatchObject({
      towerType: "laser",
      amount: 90,
      killed: true,
    });
  });

  it("credits exactly one kill when extra hits land on an already-dead enemy", () => {
    statsActions(testWorld).startRunStats();
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));

    enemyActions(testWorld).damageEnemy(1, 150, { towerType: "basic" });
    enemyActions(testWorld).damageEnemy(1, 25, { towerType: "brl" });
    enemyActions(testWorld).damageEnemy(1, 10, { towerType: "laser" });

    const killed = testWorld
      .query(damageDealtRequest)
      .map((e) => e.get(damageDealtRequest)!)
      .filter((r) => r.killed);

    expect(killed).toHaveLength(1);
    expect(killed[0]).toMatchObject({ towerType: "basic", amount: 100 });
  });

  it("damageEnemy without a source raises no stats receipt", () => {
    statsActions(testWorld).startRunStats();
    enemyActions(testWorld).spawnEnemy(baseEnemy(1, 100));

    enemyActions(testWorld).damageEnemy(1, 10);

    expect(testWorld.query(damageDealtRequest)).toHaveLength(0);
  });

  it("a missing-out enemy dodges a hit: no damage, no receipt, dodge receipt raised", () => {
    seedGameplayRandom(testWorld, 7); // below the 5% dodge chance
    statsActions(testWorld).startRunStats();
    enemyActions(testWorld).spawnEnemy({
      ...baseEnemy(1, 100),
      dodgeChance: 0.05,
    });

    const dodged = enemyActions(testWorld).damageEnemy(1, 10, {
      towerType: "basic",
    });

    expect(dodged).toBe(false);
    expect(testWorld.query(EnemyState)[0]?.get(EnemyState)!.health).toBe(100);
    expect(testWorld.query(damageDealtRequest)).toHaveLength(0);
    expect(testWorld.queryFirst(enemyDodgedReceipt)).toBeDefined();
    expect(testWorld.queryFirst(enemyKilledReceipt)).toBeUndefined();
  });

  it("a missing-out enemy still takes damage when the dodge roll misses", () => {
    seedGameplayRandom(testWorld, 1); // above the 5% dodge chance
    statsActions(testWorld).startRunStats();
    enemyActions(testWorld).spawnEnemy({
      ...baseEnemy(1, 100),
      dodgeChance: 0.05,
    });

    const killed = enemyActions(testWorld).damageEnemy(1, 30, {
      towerType: "basic",
    });

    expect(killed).toBe(false);
    expect(testWorld.query(EnemyState)[0]?.get(EnemyState)!.health).toBe(70);
    expect(testWorld.query(damageDealtRequest)).toHaveLength(1);
  });

  const phantomEnemy = (id: number, health: number): Enemy => ({
    ...baseEnemy(id, health),
    type: "phantom",
    health: 70,
    maxHealth: 70,
    speed: 1.6,
    reward: 16,
    healthLoss: 2,
    phase: { solidSeconds: 3, phaseSeconds: 2, phaseSpeedMultiplier: 1.5 },
  });

  it("a phased phantom drops every hit: no damage, no stats receipt", () => {
    statsActions(testWorld).startRunStats();
    const entity = enemyActions(testWorld).spawnEnemy(phantomEnemy(1, 70));

    runPhaseSystem(testWorld, 0);
    runPhaseSystem(testWorld, 3);
    expect(entity.get(EnemyPhase)).toEqual({
      isPhased: true,
      nextTransitionAt: 5,
    });

    const dropped = enemyActions(testWorld).damageEnemy(1, 10, {
      towerType: "basic",
    });

    expect(dropped).toBe(false);
    expect(testWorld.query(EnemyState)[0]?.get(EnemyState)!.health).toBe(70);
    expect(testWorld.query(damageDealtRequest)).toHaveLength(0);
    expect(testWorld.queryFirst(enemyDodgedReceipt)).toBeUndefined();
  });

  it("a solid phantom takes damage normally", () => {
    statsActions(testWorld).startRunStats();
    enemyActions(testWorld).spawnEnemy(phantomEnemy(2, 70));

    runPhaseSystem(testWorld, 0);
    runPhaseSystem(testWorld, 1);

    const killed = enemyActions(testWorld).damageEnemy(2, 30, {
      towerType: "basic",
    });

    expect(killed).toBe(false);
    expect(testWorld.query(EnemyState)[0]?.get(EnemyState)!.health).toBe(40);
    expect(testWorld.query(damageDealtRequest)).toHaveLength(1);
  });

  it("handleEnemyDeath raises a moneyEarnedRequest for the reward (non-menu)", () => {
    statsActions(testWorld).startRunStats();
    const enemy = baseEnemy(1, 100);
    enemy.reward = 7;
    enemyActions(testWorld).spawnEnemy(enemy);

    enemyActions(testWorld).removeEnemy(1, false);

    const receipt = testWorld.queryFirst(moneyEarnedRequest);
    expect(receipt?.get(moneyEarnedRequest)).toEqual({ amount: 7 });
  });

  it("handleEnemyDeath raises no money receipt in the menu (no stats entity)", () => {
    const enemy = baseEnemy(2, 100);
    enemy.reward = 5;
    enemyActions(testWorld).spawnEnemy(enemy);

    enemyActions(testWorld).removeEnemy(2, false);

    expect(testWorld.queryFirst(moneyEarnedRequest)).toBeUndefined();
    expect(testWorld.queryFirst(IsStats)).toBeUndefined();
  });
});

describe("enemyActions.getRemainingEnemyCount (wave-end clarity)", () => {
  let ids: number[];
  let idCounter: number;

  beforeEach(() => {
    // Start a run so the splitter counts as discovered.
    runActions(testWorld).startRun();
    useGameStore.setState({
      enemyTypes: {
        splitter: {
          id: "splitter",
          name: "Splitter",
          health: 90,
          speed: 1.5,
          reward: 18,
          color: "#06b6d4",
          size: 0.45,
          healthLoss: 2,
          split: { minChildren: 2, maxChildren: 4 },
        },
      } as Record<EnemyType, EnemyConfig>,
    });
    enemyActions(testWorld).clearAllEnemies();
    for (const entity of testWorld.query(splitRequest)) entity.destroy();
    ids = [];
    idCounter = 1000;
  });

  const nextId = () => {
    ids.push(idCounter);
    return idCounter++;
  };

  it("stays above zero from the killing blow until the splitter's children are all dead", () => {
    const actions = enemyActions(testWorld);
    actions.spawnEnemy(splitterEnemy(10, 90));

    actions.damageEnemy(10, 90);
    expect(actions.getLivingEnemyCount()).toBe(0);
    expect(actions.getRemainingEnemyCount()).toBe(1);

    runEnemyDeathSystem(testWorld, 0);
    expect(actions.getLivingEnemyCount()).toBe(0);
    expect(actions.getRemainingEnemyCount()).toBe(1);

    runEnemyDeathSystem(testWorld, SPLITTER_DEATH_PREBURST_SECONDS);
    expect(actions.getLivingEnemyCount()).toBe(0);
    expect(actions.getRemainingEnemyCount()).toBe(1);

    runEnemySplitSystem(testWorld, nextId);
    const children = getEnemySnapshots(testWorld);
    expect(children.length).toBeGreaterThanOrEqual(2);
    expect(actions.getRemainingEnemyCount()).toBe(children.length);

    for (const child of children) {
      actions.damageEnemy(child.id, child.maxHealth + 1);
    }
    expect(actions.getLivingEnemyCount()).toBe(0);
    expect(actions.getRemainingEnemyCount()).toBe(children.length);

    runEnemyDeathSystem(testWorld, 0);
    expect(actions.getRemainingEnemyCount()).toBe(children.length);
    runEnemyDeathSystem(testWorld, SPLITTER_DEATH_PREBURST_SECONDS + 0.05);
    expect(actions.getRemainingEnemyCount()).toBe(0);
    expect(actions.getLivingEnemyCount()).toBe(0);
  });

  it("reaches zero as soon as a non-splitter death is settled", () => {
    const actions = enemyActions(testWorld);
    actions.spawnEnemy(baseEnemy(20, 100));

    actions.damageEnemy(20, 100);
    expect(actions.getRemainingEnemyCount()).toBe(1);

    runEnemyDeathSystem(testWorld, 0);
    expect(actions.getRemainingEnemyCount()).toBe(0);
  });
});

it("isolates same-id enemies, updates and cleanup between worlds", () => {
  const first = createWorld();
  const second = createWorld();
  try {
    const a = enemyActions(first).spawnEnemy(baseEnemy(1, 100));
    const b = enemyActions(second).spawnEnemy(baseEnemy(1, 50));
    expect(a.isAlive()).toBe(true);
    enemyActions(second).updateEnemy(1, { health: 25 });
    expect(a.get(EnemyState)?.health).toBe(100);
    expect(b.get(EnemyState)?.health).toBe(25);
    const replacement = enemyActions(second).spawnEnemy(baseEnemy(1, 30));
    expect(b.isAlive()).toBe(false);
    expect(a.isAlive()).toBe(true);
    enemyActions(first).clearAllEnemies();
    expect(replacement.isAlive()).toBe(true);
    enemyActions(second).clearAllEnemies();
    expect(second.query(IsEnemy)).toHaveLength(0);
  } finally {
    first.destroy();
    second.destroy();
  }
});
