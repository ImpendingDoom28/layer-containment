import type { World } from "koota";
import type { LevelConfigData } from "../configs/levelConfig";
import type { EnemyType } from "../types/game";
import type { GameConfigRuntimeData } from "../ecs/publishGameConfig";
import {
  getLevelGridOffset,
  withRecalculatedBuildingCoordinates,
  withRecalculatedWaterCoordinates,
} from "../../utils/levelEditor";
import { buildCanyonBridgePaths } from "../../utils/canyonBridges";
import { getPlanetRadius } from "../../utils/planetSurfaceMapping";
import { getUpgradeStacks } from "../../utils/upgradeStacks";
import { createTileBlockage } from "../../utils/tilePlacement";
import { enemyActions } from "../ecs/actions/enemyActions";
import { getGameplayEntityIds } from "../ecs/gameplayEntityIds";
import { levelActions } from "../ecs/actions/levelActions";
import { publishGameConfigToWorld } from "../ecs/publishGameConfig";
import { towerActions } from "../ecs/actions/towerActions";
import { splitRequest } from "../ecs/traits/split";
import { IsWaveState } from "../ecs/traits/wave";
const getMaxEntityId = (entities: ReadonlyArray<{ id: number }>): number =>
  entities.reduce((currentMax, entity) => Math.max(currentMax, entity.id), 0);

export const clearLevel = (world: World) => {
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
};

export const prepareLevel = (
  world: World,
  levelData: LevelConfigData,
  levelRun: number,
  {
    towerTypes,
    enemyTypes,
    enemyUpgrades,
    tileSize,
    pathWidth,
    towerSellPriceMultiplier,
    towerHeight,
    fullRefund,
  }: GameConfigRuntimeData & { pathWidth: number }
) => {
  if (!towerTypes || !enemyTypes || !enemyUpgrades)
    throw new Error("Game config is not ready");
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

  const gridOffset = getLevelGridOffset(gridSize, tileSize);
  // Single point of change for bridge elevation: enemies, tower aiming, and the
  // path strip all read these waypoints, so they follow automatically.
  const pathWaypoints = buildCanyonBridgePaths(
    rawPathWaypoints,
    levelData.canyons,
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
    canyons: levelData.canyons,
  });

  // Published as a single world entity so the simulation AND the view read it from
  // the world (the pipeline stays portable to a plain `testWorld`). Must exist
  // before any enemy spawns: `spawnEnemy` derives the initial facing from its waypoints.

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
    canyons: levelData.canyons,
    blockage: tileBlockage,
    projectiles,
    quests,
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

  return portalPositions;
};
