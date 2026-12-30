import { create } from "zustand";
import type { World } from "koota";

import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
} from "../types/game";
import type { LevelConfigData } from "../configs/levelConfig";
import {
  getLevelGridOffset,
  withRecalculatedBuildingCoordinates,
  withRecalculatedWaterCoordinates,
} from "../../utils/levelEditor";
import { buildCanyonBridgePaths } from "../../utils/canyonBridges";
import { getPlanetRadius } from "../../utils/planetSurfaceMapping";
import { getUpgradeStacks } from "../../utils/upgradeStacks";
import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../types/enums/events";
import { createTileBlockage } from "../../utils/tilePlacement";
import { enemyActions } from "../ecs/actions/enemyActions";
import { getGameplayEntityIds } from "../ecs/gameplayEntityIds";
import { levelActions } from "../ecs/actions/levelActions";
import { publishGameConfigToWorld } from "../ecs/publishGameConfig";
import { towerActions } from "../ecs/actions/towerActions";
import { splitRequest } from "../ecs/traits/split";
import { IsWaveState } from "../ecs/traits/wave";
import { useGameStore } from "./useGameStore";

type LevelStoreState = {
  isLevelConfigLoaded: boolean;
  /** Set when the level config load failed; the UI shows an error with a retry. */
  levelLoadError: string | null;
  /** Bumped on retry to restart a failed level load. */
  levelLoadRetryToken: number;
  /**
   * Id of the in-progress load. Monotonic — never reset by `resetLevelState` — so
   * `CometStrike` can tell a fresh load from a stale one.
   */
  levelEnterRun: number;
};

type LevelStoreActions = {
  resetLevelState: (world: World) => void;
  setLevelLoadError: (error: string | null) => void;
  retryLevelLoad: () => void;
  initializeLevelState: (
    world: World,
    levelData: LevelConfigData,
    tileSize: number,
    runtime?: LevelRuntimeConfig
  ) => void;
};

/**
 * Difficulty-transformed runtime slice published alongside the level config.
 * Absent = the raw game config (ambient/testing/stress load paths).
 */
export type LevelRuntimeConfig = {
  enemyTypes: Record<EnemyType, EnemyConfig>;
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig>;
  fullRefund: boolean;
};

type LevelStore = LevelStoreState & LevelStoreActions;

const DEFAULT_STATE: LevelStoreState = {
  isLevelConfigLoaded: false,
  levelLoadError: null,
  levelLoadRetryToken: 0,
  levelEnterRun: 0,
};

const getMaxEntityId = (entities: ReadonlyArray<{ id: number }>): number =>
  entities.reduce((currentMax, entity) => Math.max(currentMax, entity.id), 0);

export const useLevelStore = create<LevelStore>((set) => ({
  ...DEFAULT_STATE,

  initializeLevelState: (
    world,
    levelData: LevelConfigData,
    tileSize: number,
    runtime?: LevelRuntimeConfig
  ) => {
    const {
      towerTypes,
      enemyTypes: baseEnemyTypes,
      enemyUpgrades: baseEnemyUpgrades,
      pathWidth,
      towerSellPriceMultiplier,
      towerHeight,
    } = useGameStore.getState();

    if (!towerTypes || !baseEnemyTypes || !baseEnemyUpgrades) return;

    const {
      gridSize,
      pathWaypoints: rawPathWaypoints,
      enemies,
      towers,
      buildings,
      waters,
      waveConfigs,
      quests,
      boss,
      projectiles,
      enemyWeights,
    } = levelData;

    // The difficulty transform replaces the raw game config for this run.
    const enemyTypes = runtime?.enemyTypes ?? baseEnemyTypes;
    const enemyUpgrades = runtime?.enemyUpgrades ?? baseEnemyUpgrades;
    // The full-refund tag is gated on this flag (the sell action reads it from the world).
    const fullRefund = runtime?.fullRefund ?? true;

    const gridOffset = getLevelGridOffset(gridSize, tileSize);
    // Single point of change for bridge elevation: enemies, tower aiming, and the
    // path strip all read these waypoints, so they follow automatically.
    const pathWaypoints = buildCanyonBridgePaths(
      rawPathWaypoints,
      levelData.canyons ?? [],
      waters,
      gridSize,
      tileSize
    );
    const actions = enemyActions(world);
    const tower = towerActions(world);

    actions.clearAllEnemies();
    tower.clearAllTowers();

    const levelBuildings = buildings.map((building) =>
      withRecalculatedBuildingCoordinates(building, gridSize, tileSize)
    );

    const levelWaters = waters.map((water) =>
      withRecalculatedWaterCoordinates(water, levelData.gridSize, tileSize)
    );

    // Static blockage baked once per load: paths, water, canyons and buildings never
    // change during play, so placement checks read precomputed masks.
    const tileBlockage = createTileBlockage({
      gridSize,
      gridOffset,
      tileSize,
      pathWaypoints,
      pathWidth,
      buildings: levelBuildings,
      waters: levelWaters,
      canyons: levelData.canyons ?? [],
    });

    // Published as a single world entity so the simulation AND the view read it from
    // the world (the pipeline stays portable to a plain `testWorld`). Must exist
    // before any enemy spawns: `spawnEnemy` derives the initial facing from its waypoints.
    const levelRun = useLevelStore.getState().levelEnterRun + 1;
    levelActions(world).spawnLevelEntity({
      run: levelRun,
      gridSize,
      radius: getPlanetRadius(gridSize, tileSize),
      gridOffset,
      tileSize,
      pathWaypoints,
      totalWaves: waveConfigs.length,
      waveConfigs,
      boss: boss ?? null,
      buildings: levelBuildings,
      enemyWeights: enemyWeights as Record<EnemyType, number> | null,
      waters: levelWaters,
      canyons: levelData.canyons ?? [],
      blockage: tileBlockage,
      projectiles,
      quests: quests ?? [],
    });
    // Must run before anything reads the config traits. The store owns the projection
    // (the ECS core takes the config as a parameter instead of reading the store).
    publishGameConfigToWorld(world, {
      towerTypes,
      enemyTypes,
      enemyUpgrades,
      tileSize,
      towerSellPriceMultiplier,
      towerHeight,
      fullRefund,
    });

    const ids = getGameplayEntityIds(world);
    ids.tower.ensureAtLeast(getMaxEntityId(towers) + 1);
    ids.enemy.ensureAtLeast(getMaxEntityId(enemies) + 1);
    ids.projectile.ensureAtLeast(getMaxEntityId(projectiles) + 1);

    const levelEnemies = enemies.map((enemy) => ({
      ...enemyTypes[enemy.type],
      ...enemy,
      pathIndex: enemy.pathIndex ?? 0,
      maxHealth: enemy.health,
      upgradeStacks: enemy.upgradeStacks ?? getUpgradeStacks(enemy.upgrades),
    }));
    for (const enemy of levelEnemies) {
      actions.spawnEnemy(enemy);
    }

    // Pre-placed towers sell at the standard fraction (no `PlacedBetweenWaves`).
    for (const cfgTower of towers) {
      if (!towerTypes[cfgTower.type]) continue;
      tower.spawnTower(
        cfgTower.id,
        cfgTower.type,
        cfgTower.gridX,
        cfgTower.gridZ,
        cfgTower.x,
        cfgTower.z,
        false
      );
    }

    // A path with no waypoints (the schema allows an empty inner array) has no portal.
    const portalPositions = pathWaypoints
      .filter((path) => path.length > 0)
      .map((path) => ({ x: path[0].x, z: path[0].z }));

    // The store keeps only the load's lifecycle flags; all level data lives on `IsLevel`.
    set((state) => ({
      isLevelConfigLoaded: true,
      levelEnterRun: state.levelEnterRun + 1,
    }));

    gameEvents.emit(GameEvent.LEVEL_ENTERED, {
      run: useLevelStore.getState().levelEnterRun,
      portalPositions,
    });
  },

  setLevelLoadError: (error) => {
    set({ levelLoadError: error });
  },

  retryLevelLoad: () => {
    // Clearing the error re-arms the load effect; the token bump covers retrying while
    // the previous attempt is still in flight.
    set((state) => ({
      levelLoadError: null,
      levelLoadRetryToken: state.levelLoadRetryToken + 1,
    }));
  },

  resetLevelState: (world) => {
    enemyActions(world).clearAllEnemies();
    // A splitter killed moments before the reset leaves a pending splitRequest behind.
    for (const entity of world.query(splitRequest)) {
      if (entity.isAlive()) entity.destroy();
    }
    // Leaving towers behind would show the previous run's until the next load.
    towerActions(world).clearAllTowers();
    // Leaving it would let the pipeline read stale paths/waves for a level no longer loaded.
    levelActions(world).removeLevelEntity();
    // The next run's first wave-system tick reseeds the wave-state entity.
    for (const entity of world.query(IsWaveState)) {
      entity.destroy();
    }
    set((state) => ({
      ...DEFAULT_STATE,
      // Monotonic across resets so a restart replays the comet reveal on the same level.
      levelEnterRun: state.levelEnterRun,
    }));
  },
}));

export const initializeLevelStateSelector = (state: LevelStore) =>
  state.initializeLevelState;
export const isLevelConfigLoadedSelector = (state: LevelStore) =>
  state.isLevelConfigLoaded;
export const levelLoadErrorSelector = (state: LevelStore) =>
  state.levelLoadError;
export const levelLoadRetryTokenSelector = (state: LevelStore) =>
  state.levelLoadRetryToken;
export const setLevelLoadErrorSelector = (state: LevelStore) =>
  state.setLevelLoadError;
export const retryLevelLoadSelector = (state: LevelStore) =>
  state.retryLevelLoad;
export const resetLevelStateSelector = (state: LevelStore) =>
  state.resetLevelState;
