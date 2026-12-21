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
import { levelActions } from "../ecs/actions/levelActions";
import { publishGameConfigToWorld } from "../ecs/publishGameConfig";
import { towerActions } from "../ecs/actions/towerActions";
import { splitRequest } from "../ecs/traits/split";
import { IsWaveState } from "../ecs/traits/wave";
import { useGameStore } from "./useGameStore";

type LevelStoreState = {
  isLevelConfigLoaded: boolean;
  /** Set when loading the level config failed; the UI shows an error with a retry. */
  levelLoadError: string | null;
  /** Bumped on retry to restart a failed level load. */
  levelLoadRetryToken: number;
  /**
   * The id of the level load currently in progress (a new run, a restart, or
   * the main menu loading its ambient level). Monotonic — it is never reset
   * by `resetLevelState` — so the scene's `CometStrike` orchestrator can tell
   * a fresh load from a stale one and every load gets a unique id (a restart
   * replays the comet reveal even on the same level).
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
 * The difficulty-transformed runtime slice the game session publishes alongside
 * the level config: the scaled enemy/upgrade catalogs and the full-refund
 * flag. Absent = the raw game config (the ambient/testing/stress load paths).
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

export const getMaxEntityId = (
  entities: ReadonlyArray<{ id: number }>
): number =>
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

    // The difficulty transform (the game session's `startRun` passes the
    // scaled catalogs as `runtime`) replaces the raw game config for this run;
    // the ambient/testing/stress load paths leave `runtime` undefined and
    // publish the raw config.
    const enemyTypes = runtime?.enemyTypes ?? baseEnemyTypes;
    const enemyUpgrades = runtime?.enemyUpgrades ?? baseEnemyUpgrades;
    // Hard disables the build-phase full refund: the full-refund tag is gated
    // on this flag (the sell action reads it from the world).
    const fullRefund = runtime?.fullRefund ?? true;

    const gridOffset = getLevelGridOffset(gridSize, tileSize);
    // Bake a bridge elevation into any path that crosses a canyon (flush) or
    // open water (raised). This is the single point of change: enemies
    // (position.y = waypoint.y), tower aiming (targetPathPos.y), and the path
    // strip render (yBase + pathYOffset) all read these waypoints, so they all
    // follow the bridge height automatically.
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
    // A fresh level load replaces the run's towers: the previous run's
    // entities are destroyed (koota sweeps the Targeting relation pairs in
    // both directions), then the level's pre-placed towers are spawned as
    // `IsTower` entities.
    tower.clearAllTowers();

    const levelBuildings = buildings.map((building) =>
      withRecalculatedBuildingCoordinates(building, gridSize, tileSize)
    );

    const levelWaters = waters.map((water) =>
      withRecalculatedWaterCoordinates(water, levelData.gridSize, tileSize)
    );

    // Static blockage is baked here, once per load: paths, water, canyons and
    // buildings never change during play, so the per-tile placement checks
    // (tower placement, the placement overlay) read precomputed masks.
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

    // The level's static data is published as a single world entity so the
    // simulation AND the view read it from the world (paths, grid radius, wave
    // plan, boss, LOS buildings, waters, canyons, blockage) — the pipeline
    // becomes portable to a plain `testWorld`, and the store keeps no mirror of
    // any of it. The load's `run` id (the monotonic counter the store bumps
    // below) is stamped here too, so the world-side comet-reveal gate can match
    // a reveal's `run` against the current load. It must exist before any
    // enemy spawns: `spawnEnemy` derives each enemy's initial facing (the
    // direction along the path) from the level entity's waypoints.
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
    // The game config's runtime-facing data (tower/enemy catalogs, tile size,
    // sell multiplier) is published onto the world here too, so the sim reads
    // it from there (the wave system's catalog gate, the portal-preview sizes,
    // the enemy spawner, the combat system). Must run before anything reads
    // the config traits. The store owns the projection (the ECS core takes the
    // config as a parameter instead of reading the store itself).
    publishGameConfigToWorld(world, {
      towerTypes,
      enemyTypes,
      enemyUpgrades,
      tileSize,
      towerSellPriceMultiplier,
      towerHeight,
      fullRefund,
    });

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

    // The level's pre-placed towers are spawned as `IsTower` entities: the
    // world x/z come from the level config, the grid cell is the placement
    // occupancy. Pre-placed towers were not placed in the current build
    // phase, so they sell at the standard fraction (no `PlacedBetweenWaves`).
    for (const cfgTower of towers) {
      if (!towerTypes[cfgTower.type]) continue;
      // The level config carries the tower's world coordinates (baked at
      // authoring time); the grid cell is the placement-occupancy key.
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

    // Each spawn portal is a path's first waypoint; a path with no waypoints
    // (the schema allows an empty inner array) has no portal, so skip it rather
    // than index at `[0]`.
    const portalPositions = pathWaypoints
      .filter((path) => path.length > 0)
      .map((path) => ({ x: path[0].x, z: path[0].z }));

    // A fresh level load gets a unique id (the monotonic counter) and raises
    // the `LEVEL_ENTERED` event so the scene's `CometStrike` orchestrator —
    // which is subscribed for the whole time the scene is mounted — plays its
    // one-shot load comet. The event carries the portals' flat-field
    // positions; the scene maps them onto the planet surface itself. A scene
    // that mounts *after* this load (the game flow) re-arms the strike on
    // mount from the world's `CometReveal` (a `null` or other-run armed reveal) and skips
    // one that has already completed. The level's declarative quests were
    // stamped onto the `IsLevel` entity with the rest of the static level
    // data; the run's live counters live on the per-run `IsQuests` entity.

    // The store keeps only the load's lifecycle flags (the view's loading gate
    // and the retry/error UI); every piece of level data now lives on the
    // `IsLevel` entity above, so nothing else is mirrored here.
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
    // Clearing the error re-arms the level system's load effect (it skips
    // when `levelLoadError` is set); the token bump covers the edge case of
    // retrying while the previous attempt is still in flight.
    set((state) => ({
      levelLoadError: null,
      levelLoadRetryToken: state.levelLoadRetryToken + 1,
    }));
  },

  resetLevelState: (world) => {
    enemyActions(world).clearAllEnemies();
    // A splitter killed moments before the reset leaves a pending splitRequest
    // behind; clear it so the new level does not spawn its children.
    for (const entity of world.query(splitRequest)) {
      if (entity.isAlive()) entity.destroy();
    }
    // The reset also clears the run's towers: the view reads the world, so
    // leaving the entities behind would show the previous run's towers until
    // the next load replaces them.
    towerActions(world).clearAllTowers();
    // The level entity is torn down with the level (the next load spawns a
    // fresh one): leaving it would let the pipeline read stale paths / waves
    // for a level that is no longer loaded.
    levelActions(world).removeLevelEntity();
    // The wave system's derived view state (the readiness flags, the portal
    // previews) is world state now: the wave-state entity is destroyed with
    // the level, and the next run's first wave-system tick reseeds it.
    for (const entity of world.query(IsWaveState)) {
      entity.destroy();
    }
    set((state) => ({
      ...DEFAULT_STATE,
      // Keep the load id monotonic across resets so every (re)load gets a
      // unique id and a restart replays the comet reveal even on the same
      // level. The level entity (with its comet reveal) is torn down above, so
      // a stale armed reveal can never leak into the next load.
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
