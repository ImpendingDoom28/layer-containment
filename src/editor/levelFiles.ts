import type { z } from "zod";

import {
  DEFAULT_STARTING_HEALTH,
  type LevelConfigData,
  type levelConfigSchema,
} from "../game/configs/levelConfig";
import type {
  CanyonConfig,
  PathWaypoint,
  WaterBody,
  WaterBodyConfig,
} from "../game/types/game";
import {
  tileToWaypoint,
  waypointToTile,
  withRecalculatedBuildingCoordinates,
} from "../game/level/grid";

const DEFAULT_LEVEL_NAME = "custom";
const DEFAULT_STARTING_MONEY = 1000;
const DEFAULT_GRID_SIZE = 20;
export const clampWaterToGrid = (
  water: WaterBodyConfig | WaterBody,
  gridSize: number
): WaterBodyConfig => ({
  id: water.id,
  gridX: Math.max(0, Math.min(gridSize - 1, water.gridX)),
  gridZ: Math.max(0, Math.min(gridSize - 1, water.gridZ)),
  shape: water.shape,
  color: water.color,
  variant: water.variant,
  ...(water.width !== undefined ? { width: water.width } : {}),
  ...(water.depth !== undefined ? { depth: water.depth } : {}),
});

export const filterWatersToGrid = (
  waters: WaterBodyConfig[],
  gridSize: number
): WaterBodyConfig[] => {
  const filtered = waters.filter(
    (w) =>
      w.gridX >= 0 && w.gridX < gridSize && w.gridZ >= 0 && w.gridZ < gridSize
  );
  const seen = new Set<string>();
  const out: WaterBodyConfig[] = [];
  for (const w of filtered) {
    const key = `${w.gridX},${w.gridZ}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
  }
  return out;
};

export const filterCanyonsToGrid = (
  canyons: CanyonConfig[],
  gridSize: number
): CanyonConfig[] => {
  const filtered = canyons.filter(
    (c) =>
      c.gridX >= 0 && c.gridX < gridSize && c.gridZ >= 0 && c.gridZ < gridSize
  );
  const seen = new Set<string>();
  const out: CanyonConfig[] = [];
  for (const c of filtered) {
    const key = `${c.gridX},${c.gridZ}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
};

export const getNextCanyonId = (level: LevelConfigData) => {
  const maxId = level.canyons.reduce(
    (currentMax, canyon) => Math.max(currentMax, canyon.id),
    0
  );

  return maxId + 1;
};

export const createCanyonDefaults = (
  gridX: number,
  gridZ: number,
  level: LevelConfigData
): CanyonConfig => ({
  id: getNextCanyonId(level),
  gridX,
  gridZ,
});

export const createEmptyLevelConfig = (
  name: string = DEFAULT_LEVEL_NAME
): LevelConfigData => {
  return {
    name,
    label: "",
    description: "",
    startingHealth: DEFAULT_STARTING_HEALTH,
    startingMoney: DEFAULT_STARTING_MONEY,
    gridSize: DEFAULT_GRID_SIZE,
    waters: [],
    canyons: [],
    pathWaypoints: [[]],
    waveConfigs: [],
    quests: [],
    buildings: [],
    towers: [],
    enemies: [],
    projectiles: [],
    enemyWeights: null,
  };
};

export const sanitizeLevelFileName = (name: string) => {
  const normalized = name.trim().toLowerCase();
  const safeName = normalized
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/_+/g, "_")
    .replace(/(^_+)|(_+$)/g, "");

  return safeName || DEFAULT_LEVEL_NAME;
};

export const buildLevelFileName = (name: string) => {
  return `level_${sanitizeLevelFileName(name)}.json`;
};

export const normalizeImportedLevel = (
  level: LevelConfigData,
  tileSize: number
): LevelConfigData => {
  const watersFiltered = filterWatersToGrid(level.waters, level.gridSize);
  const canyonsFiltered = filterCanyonsToGrid(level.canyons, level.gridSize);
  return {
    ...level,
    name: level.name.trim() || DEFAULT_LEVEL_NAME,
    waters: watersFiltered,
    canyons: canyonsFiltered,
    buildings: level.buildings.map((building) =>
      withRecalculatedBuildingCoordinates(building, level.gridSize, tileSize)
    ),
  };
};

export const compactLevelConfig = (
  level: LevelConfigData
): z.input<typeof levelConfigSchema> => {
  const {
    waters,
    canyons,
    quests,
    buildings,
    towers,
    enemies,
    projectiles,
    waveConfigs,
    enemyWeights,
    ...required
  } = level;
  return {
    ...required,
    ...(waters.length ? { waters } : {}),
    ...(canyons.length ? { canyons } : {}),
    ...(quests.length ? { quests } : {}),
    ...(buildings.length ? { buildings } : {}),
    ...(towers.length ? { towers } : {}),
    ...(enemies.length ? { enemies } : {}),
    ...(projectiles.length ? { projectiles } : {}),
    ...(enemyWeights !== null ? { enemyWeights } : {}),
    ...(waveConfigs.length ? { waveConfigs } : {}),
  };
};

export const createExportableLevel = (
  level: LevelConfigData,
  tileSize: number
): LevelConfigData => {
  const watersFiltered = filterWatersToGrid(level.waters, level.gridSize);
  const canyonsFiltered = filterCanyonsToGrid(level.canyons, level.gridSize);
  return {
    ...level,
    name: level.name.trim(),
    waters: watersFiltered,
    canyons: canyonsFiltered,
    buildings: level.buildings.map((building) =>
      withRecalculatedBuildingCoordinates(building, level.gridSize, tileSize)
    ),
  };
};

export const resizePathWaypoints = (
  pathWaypoints: PathWaypoint[][],
  currentGridSize: number,
  nextGridSize: number,
  tileSize: number
) => {
  return pathWaypoints.map((path) =>
    path.map((waypoint) =>
      tileToWaypoint(
        waypointToTile(waypoint, currentGridSize, tileSize),
        nextGridSize,
        tileSize
      )
    )
  );
};
