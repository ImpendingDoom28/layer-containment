import { beforeEach, describe, expect, it } from "vitest";

import { enemyActions } from "../actions/enemyActions";
import { getGameplayEntityIds } from "../gameplayEntityIds";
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

// The test advances the simulation time explicitly.
const tick = (simulationTimeSeconds: number) =>
  runMainMenuAmbientSpawnSystem(testWorld, simulationTimeSeconds);

describe("runMainMenuAmbientSpawnSystem", () => {
  beforeEach(() => {
    // `testWorld` is a module singleton: clear everything the tests leave behind.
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
    testWorld.spawn(IsAmbientSpawner, AmbientSpawnState());
  });

  it("does nothing when there is no spawner entity", () => {
    for (const entity of testWorld.query(IsAmbientSpawner)) entity.destroy();
    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);
  });

  it("holds ambient spawns until the comet reveal has settled", () => {
    const run = testWorld.queryFirst(IsLevel)?.get(LevelRun)?.run ?? 0;
    testWorld.queryFirst(IsLevel)?.set(CometReveal, { run, phase: "armed" });
    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);

    testWorld.queryFirst(IsLevel)?.set(CometReveal, null);
    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBeGreaterThan(0);
  });

  it("respects the random spawn interval between spawns", () => {
    // `lastSpawnAt` is seeded at 0, so the first spawn waits a full random interval.
    tick(0.1);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(0);

    tick(3);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(1);

    tick(3.1);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(1);
  });

  it("holds the living count at the maximum", () => {
    const max = 50;
    for (let i = 0; i < max; i++) {
      spawnLevelEnemy(
        testWorld,
        getGameplayEntityIds(testWorld).enemy.getNextId,
        "basic"
      );
    }
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(max);

    tick(100);
    expect(enemyActions(testWorld).getLivingEnemyCount()).toBe(max);
  });

  it("records the last spawn's time on the spawner entity", () => {
    tick(3);
    const spawner = testWorld.queryFirst(IsAmbientSpawner)!;
    expect(spawner.get(AmbientSpawnState)!.lastSpawnAt).toBe(3);
  });
});
