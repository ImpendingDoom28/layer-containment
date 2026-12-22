import { beforeEach, describe, expect, it } from "vitest";

import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { publishGameConfigToWorld } from "../publishGameConfig";
import { testWorld } from "../world";
import { useGameStore } from "../../stores/useGameStore";
import { useLevelStore } from "../../stores/useLevelStore";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeId,
  EnemyUpgradeConfig,
} from "../../types/game";
import { AmbientSpawnState, IsAmbientSpawner } from "../traits/ambient";
import { CometReveal, IsLevel, LevelRun } from "../traits/level";
import { spawnLevelEnemy } from "../spawnLevelEnemy";
import { runMainMenuAmbientSpawnSystem } from "./mainMenuAmbientSpawnSystem";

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

let nextId = 0;

// The scene's frame loop drives the system with the pause-aware simulation
// time; the test advances it explicitly.
const tick = (simulationTimeSeconds: number) =>
  runMainMenuAmbientSpawnSystem(
    testWorld,
    simulationTimeSeconds,
    () => ++nextId
  );

describe("runMainMenuAmbientSpawnSystem", () => {
  beforeEach(() => {
    // `testWorld` is a module singleton: clear everything the tests leave
    // behind (enemies and the spawner) every time.
    enemyActions(testWorld).clearAllEnemies();
    for (const entity of testWorld.query(IsAmbientSpawner)) entity.destroy();
    useLevelStore.getState().resetLevelState(testWorld);
    useGameStore.setState({
      gameStatus: "menu",
      enemyTypes: {
        basic: basicConfig,
      } as Record<EnemyType, EnemyConfig>,
      enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
    });
    // The simulation reads the enemy catalog from the world, so the fixture
    // publishes it after the store change (the config is a parameter now).
    publishGameConfigToWorld(testWorld, {
      towerTypes: null,
      enemyTypes: {
        basic: basicConfig,
      } as Record<EnemyType, EnemyConfig>,
      enemyUpgrades: {} as Record<EnemyUpgradeId, EnemyUpgradeConfig>,
      tileSize: 1,
      towerSellPriceMultiplier: 1,
      towerHeight: 1,
      fullRefund: true,
    });
    // A single path so the ambient enemies have somewhere to walk, and a
    // weighted table (all basic) so the type pick is deterministic. Both are
    // the level's static data, read by the system from the `IsLevel` entity
    // (no store in the sim).
    levelActions(testWorld).spawnLevelEntity({
      run: 1,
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
      enemyWeights: { basic: 1 } as Record<EnemyType, number>,
      waters: [],
      canyons: [],
      blockage: null,
      projectiles: [],
      quests: [],
    });
    // The spawner entity the scene spawns on mount; its pacing state is the
    // system's only world-side state.
    testWorld.spawn(IsAmbientSpawner, AmbientSpawnState());
    nextId = 0;
  });

  it("does nothing when there is no spawner entity", () => {
    for (const entity of testWorld.query(IsAmbientSpawner)) entity.destroy();
    tick(100); // long past any interval
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);
  });

  it("holds ambient spawns until the comet reveal has settled", () => {
    const run = testWorld.queryFirst(IsLevel)?.get(LevelRun)?.run ?? 0;
    // The comet is in flight (the reveal is `armed`): no spawns, however far
    // past the spawn interval we are.
    testWorld.queryFirst(IsLevel)?.set(CometReveal, { run, phase: "armed" });
    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);

    // Once the reveal has cleared (no current run's reveal), spawns resume.
    testWorld.queryFirst(IsLevel)?.set(CometReveal, null);
    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBeGreaterThan(0);
  });

  it("respects the random spawn interval between spawns", () => {
    // `lastSpawnAt` is seeded at 0 (the default), so the first spawn waits a
    // full random interval from sim time 0 — well inside the minimum 0.5s
    // interval, nothing has spawned yet.
    tick(0.1);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);

    // Past the maximum 2s interval: whatever random interval was rolled, it is
    // due, so the first spawn happens.
    tick(3);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(1);

    // Well inside the minimum 0.5s interval after that spawn: no second spawn.
    tick(3.1);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(1);
  });

  it("holds the living count at the maximum", () => {
    const max = 50; // MAIN_MENU_ENEMY_SPAWN_CONFIG.maxEnemies
    // Pre-fill the field to the cap (the ambient stream's own ceiling).
    for (let i = 0; i < max; i++) {
      spawnLevelEnemy(testWorld, () => ++nextId, "basic");
    }
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(max);

    // Past any interval, but already at the cap: no new spawn.
    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(max);
  });

  it("records the last spawn's time on the spawner entity", () => {
    // Well past the maximum 2s interval: a spawn is guaranteed, so the
    // spawner's state records exactly the tick's time.
    tick(3);
    const spawner = testWorld.queryFirst(IsAmbientSpawner)!;
    expect(spawner.get(AmbientSpawnState)!.lastSpawnAt).toBe(3);
  });
});
