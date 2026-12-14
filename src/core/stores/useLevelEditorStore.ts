import { create } from "zustand";

import { getCssColorValue } from "../../components/ui/lib/cssUtils";
import type { LevelConfigData } from "../configs/levelConfig";
import type {
  LevelEditorSelection,
  LevelEditorTool,
  LevelEditorValidationIssue,
} from "../types/editor";
import type {
  CanyonConfig,
  EnemyType,
  PathWaypoint,
  WaveConfig,
  WaterVariant,
} from "../types/game";
import type { TileData } from "../types/utils";
import {
  createTileBlockage,
  getTilePlacementState,
  type TileBlockage,
} from "../../utils/tilePlacement";
import { findBridgeCrossings } from "../../utils/canyonBridges";
import { withCache } from "../../utils/withCache";
import { clampGridSize } from "../../utils/gridSizeLimits";
import { validateLevel } from "../../utils/validateLevel";
import {
  clampWaterToGrid,
  computeWaveTotalEnemies,
  createCanyonDefaults,
  createEmptyLevelConfig,
  filterCanyonsToGrid,
  filterWatersToGrid,
  getLevelGridOffset,
  normalizeImportedLevel,
  resizePathWaypoints,
  tileToWaypoint,
  waypointToTile,
  withRecalculatedBuildingCoordinates,
} from "../../utils/levelEditor";

/** Every enemy type the weight panel can hold a value for. */
const ALL_ENEMY_TYPES: EnemyType[] = [
  "basic",
  "fast",
  "tank",
  "medic",
  "splitter",
  "phantom",
  "corrupter",
];

type LevelEditorStoreState = {
  draftLevel: LevelConfigData;
  activeTool: LevelEditorTool;
  hoveredTile: TileData | null;
  selected: LevelEditorSelection;
  selectedPathIndex: number;
  validationIssues: LevelEditorValidationIssue[];
  hasUnsavedChanges: boolean;
  /** The water footprint painted by the water tool; `R` rotates it clockwise. */
  waterVariant: WaterVariant;
};

type LevelEditorStoreActions = {
  resetDraftLevel: () => void;
  loadDraftLevel: (level: LevelConfigData, tileSize: number) => void;
  setActiveTool: (tool: LevelEditorTool) => void;
  setHoveredTile: (tile: TileData | null) => void;
  setLevelName: (name: string) => void;
  setLabel: (value: string) => void;
  setDescription: (value: string) => void;
  setStartingHealth: (value: number) => void;
  setStartingMoney: (value: number) => void;
  setGridSize: (gridSize: number, tileSize: number) => void;
  setEnemyWeight: (enemyType: EnemyType, value: number | null) => void;
  addPath: () => void;
  selectPath: (pathIndex: number) => void;
  removeSelectedPath: () => void;
  selectBuilding: (buildingId: number) => void;
  updateSelectedBuilding: (
    updates: Partial<LevelConfigData["buildings"][number]>,
    tileSize: number
  ) => void;
  removeSelectedBuilding: () => void;
  selectWaypoint: (pathIndex: number, waypointIndex: number) => void;
  updateSelectedWaypoint: (tile: TileData, tileSize: number) => void;
  removeSelectedWaypoint: () => void;
  handleTileAction: (
    tile: TileData,
    tileSize: number,
    pathWidth: number
  ) => void;
  addWave: () => void;
  removeWave: (waveIndex: number) => void;
  addWaveEnemyGroup: (waveIndex: number) => void;
  updateWaveEnemyGroup: (
    waveIndex: number,
    enemyGroupIndex: number,
    updates: Partial<WaveConfig["enemies"][number]>
  ) => void;
  removeWaveEnemyGroup: (waveIndex: number, enemyGroupIndex: number) => void;
  validateDraftLevel: (tileSize: number) => boolean;
  clearValidationIssues: () => void;
  setWaterVariant: (variant: WaterVariant) => void;
  rotateWaterVariant: () => void;
};

type LevelEditorStore = LevelEditorStoreState & LevelEditorStoreActions;

const DEFAULT_STATE: LevelEditorStoreState = {
  draftLevel: createEmptyLevelConfig(),
  activeTool: "select",
  hoveredTile: null,
  selected: null,
  selectedPathIndex: 0,
  validationIssues: [],
  hasUnsavedChanges: false,
  waterVariant: "full",
};

const getNextBuildingId = (level: LevelConfigData) => {
  const maxId = level.buildings.reduce(
    (currentMax, building) => Math.max(currentMax, building.id),
    0
  );

  return maxId + 1;
};

const getNextWaterId = (level: LevelConfigData) => {
  const maxId = level.waters.reduce(
    (currentMax, water) => Math.max(currentMax, water.id),
    0
  );

  return maxId + 1;
};

const getWaypointSelectionForTile = (
  level: LevelConfigData,
  tile: TileData,
  tileSize: number
) => {
  for (
    let pathIndex = 0;
    pathIndex < level.pathWaypoints.length;
    pathIndex += 1
  ) {
    const path = level.pathWaypoints[pathIndex];

    for (
      let waypointIndex = 0;
      waypointIndex < path.length;
      waypointIndex += 1
    ) {
      const waypointTile = waypointToTile(
        path[waypointIndex],
        level.gridSize,
        tileSize
      );

      if (
        waypointTile.gridX === tile.gridX &&
        waypointTile.gridZ === tile.gridZ
      ) {
        return {
          pathIndex,
          waypointIndex,
        };
      }
    }
  }

  return null;
};

const ensurePathExists = (
  pathWaypoints: PathWaypoint[][],
  pathIndex: number
): PathWaypoint[][] => {
  if (pathWaypoints[pathIndex]) {
    return pathWaypoints;
  }

  const nextPaths = [...pathWaypoints];
  nextPaths[pathIndex] = [];
  return nextPaths;
};

/**
 * True when `nextPaths` introduces a bridge crossing absent from
 * `previousPaths` — two paths crossing the same bridgeable tile (canyon or
 * water) at a right angle would draw overlapping bridge decks (overlapping
 * rails). Reuses the validator's `findBridgeCrossings`, so every path-mutating
 * editor action (drawing, moving an endpoint, dragging a waypoint) blocks the
 * same case the publish check rejects.
 */
const introducesBridgeCrossing = (
  previousPaths: PathWaypoint[][],
  nextPaths: PathWaypoint[][],
  canyons: CanyonConfig[],
  waters: { gridX: number; gridZ: number }[],
  gridSize: number,
  tileSize: number
): boolean =>
  findBridgeCrossings(nextPaths, canyons, waters, gridSize, tileSize).length >
  findBridgeCrossings(previousPaths, canyons, waters, gridSize, tileSize)
    .length;

const createBuildingDefaults = (
  gridX: number,
  gridZ: number,
  level: LevelConfigData,
  tileSize: number
) => {
  return withRecalculatedBuildingCoordinates(
    {
      id: getNextBuildingId(level),
      gridX,
      gridZ,
      x: gridX,
      z: gridZ,
      shape: "box",
      width: 0.8,
      depth: 0.8,
      height: 1.8,
      color: getCssColorValue("editor-default-building"),
      style: "kit",
    },
    level.gridSize,
    tileSize
  );
};

const createWaterDefaults = (
  gridX: number,
  gridZ: number,
  level: LevelConfigData,
  variant: WaterVariant
) => ({
  id: getNextWaterId(level),
  gridX,
  gridZ,
  shape: "box" as const,
  color: getCssColorValue("scene-water"),
  variant,
});

/** Clockwise cycle over the eight partial water footprints (the palette grid). */
const WATER_VARIANT_ROTATION: Partial<Record<WaterVariant, WaterVariant>> = {
  "half-n": "half-e",
  "half-e": "half-s",
  "half-s": "half-w",
  "half-w": "half-n",
  "corner-nw": "corner-ne",
  "corner-ne": "corner-se",
  "corner-se": "corner-sw",
  "corner-sw": "corner-nw",
};

// The draft's static blockage (paths, water, canyons, buildings), cached per
// draft object and per tileSize/pathWidth: each edit produces a fresh
// `draftLevel` (the WeakMap key is collected with its draft, no manual
// invalidation) and a drag or click runs many per-tile checks against the
// same draft, so the build happens once per (draft, tile size, path width).
const getDraftBlockage = withCache(
  (
    level: LevelConfigData,
    tileSize: number,
    pathWidth: number
  ): TileBlockage =>
    createTileBlockage({
      gridSize: level.gridSize,
      gridOffset: getLevelGridOffset(level.gridSize, tileSize),
      tileSize,
      pathWaypoints: level.pathWaypoints,
      pathWidth,
      buildings: level.buildings,
      waters: level.waters,
      canyons: level.canyons,
    })
);

const getDraftTilePlacementState = (
  level: LevelConfigData,
  gridX: number,
  gridZ: number,
  tileSize: number,
  pathWidth: number
) =>
  getTilePlacementState({
    gridX,
    gridZ,
    blockage: getDraftBlockage(level, tileSize, pathWidth),
    towers: [],
  });

export const useLevelEditorStore = create<LevelEditorStore>((set, get) => ({
  ...DEFAULT_STATE,

  resetDraftLevel: () => {
    set({
      ...DEFAULT_STATE,
      draftLevel: createEmptyLevelConfig(),
    });
  },

  loadDraftLevel: (level, tileSize) => {
    const normalized = normalizeImportedLevel(level, tileSize);

    set({
      draftLevel: normalized,
      selectedPathIndex: 0,
      selected: null,
      activeTool: "select",
      hoveredTile: null,
      validationIssues: [],
      hasUnsavedChanges: false,
      waterVariant: "full",
    });
  },

  setActiveTool: (tool) => {
    set({ activeTool: tool });
  },

  setHoveredTile: (tile) => {
    set({ hoveredTile: tile });
  },

  setLevelName: (name) => {
    set((state) => ({
      draftLevel: {
        ...state.draftLevel,
        name,
      },
      hasUnsavedChanges: true,
    }));
  },

  setLabel: (value) => {
    set((state) => ({
      draftLevel: { ...state.draftLevel, label: value },
      hasUnsavedChanges: true,
    }));
  },

  setDescription: (value) => {
    set((state) => ({
      draftLevel: { ...state.draftLevel, description: value },
      hasUnsavedChanges: true,
    }));
  },

  setStartingHealth: (value) => {
    set((state) => ({
      draftLevel: { ...state.draftLevel, startingHealth: value },
      hasUnsavedChanges: true,
    }));
  },

  setStartingMoney: (value) => {
    set((state) => ({
      draftLevel: {
        ...state.draftLevel,
        startingMoney: value,
      },
      hasUnsavedChanges: true,
    }));
  },

  setGridSize: (gridSize, tileSize) => {
    set((state) => {
      const nextGridSize = clampGridSize(gridSize);

      return {
        draftLevel: {
          ...state.draftLevel,
          gridSize: nextGridSize,
          pathWaypoints: resizePathWaypoints(
            state.draftLevel.pathWaypoints,
            state.draftLevel.gridSize,
            nextGridSize,
            tileSize
          ),
          waters: filterWatersToGrid(
            state.draftLevel.waters.map((w) =>
              clampWaterToGrid(w, nextGridSize)
            ),
            nextGridSize
          ),
          canyons: filterCanyonsToGrid(state.draftLevel.canyons, nextGridSize),
          buildings: state.draftLevel.buildings.map((building) =>
            withRecalculatedBuildingCoordinates(
              {
                ...building,
                gridX: Math.max(0, Math.min(nextGridSize - 1, building.gridX)),
                gridZ: Math.max(0, Math.min(nextGridSize - 1, building.gridZ)),
              },
              nextGridSize,
              tileSize
            )
          ),
        },
        hasUnsavedChanges: true,
      };
    });
  },

  setEnemyWeight: (enemyType, value) => {
    set((state) => {
      const existingWeights = state.draftLevel.enemyWeights;
      // A level that already has weights keeps absent types at 0 (the author
      // deliberately left them out); only a fresh level (enemyWeights: null)
      // seeds the default weight of 1.
      const nextWeights = ALL_ENEMY_TYPES.reduce(
        (acc, type) => {
          acc[type] = existingWeights ? (existingWeights[type] ?? 0) : 1;
          return acc;
        },
        {} as Record<EnemyType, number>
      );

      if (value === null) {
        nextWeights[enemyType] = 0;
      } else {
        nextWeights[enemyType] = Math.max(0, value);
      }

      const hasPositiveWeight = Object.values(nextWeights).some(
        (weight) => weight > 0
      );

      return {
        draftLevel: {
          ...state.draftLevel,
          enemyWeights: hasPositiveWeight ? nextWeights : null,
        },
        hasUnsavedChanges: true,
      };
    });
  },

  addPath: () => {
    set((state) => ({
      draftLevel: {
        ...state.draftLevel,
        pathWaypoints: [...state.draftLevel.pathWaypoints, []],
      },
      selectedPathIndex: state.draftLevel.pathWaypoints.length,
      selected: {
        type: "path",
        pathIndex: state.draftLevel.pathWaypoints.length,
      },
      hasUnsavedChanges: true,
    }));
  },

  selectPath: (pathIndex) => {
    set({
      selectedPathIndex: pathIndex,
      selected: {
        type: "path",
        pathIndex,
      },
    });
  },

  removeSelectedPath: () => {
    set((state) => {
      const removedPathIndex = state.selectedPathIndex;
      if (!state.draftLevel.pathWaypoints[removedPathIndex]) {
        return state;
      }

      // A wave-group pinned to the removed portal would silently re-point to
      // whatever path slides into its index, so deletion is refused while any
      // group still targets this path. The editor UI disables the button with
      // the same rule; this keeps the store safe for programmatic callers.
      const hasPinnedGroup = state.draftLevel.waveConfigs.some((wave) =>
        wave.enemies.some((group) => group.pathIndex === removedPathIndex)
      );
      if (hasPinnedGroup) {
        return state;
      }

      const nextPaths = state.draftLevel.pathWaypoints.filter(
        (_path, pathIndex) => pathIndex !== removedPathIndex
      );

      return {
        draftLevel: {
          ...state.draftLevel,
          pathWaypoints: nextPaths.length > 0 ? nextPaths : [[]],
          // Re-index the pins of groups that targeted later paths, so a
          // group pinned to "the third portal" keeps following it.
          waveConfigs: state.draftLevel.waveConfigs.map((wave) => ({
            ...wave,
            enemies: wave.enemies.map((group) =>
              group.pathIndex !== undefined &&
              group.pathIndex > removedPathIndex
                ? { ...group, pathIndex: group.pathIndex - 1 }
                : group
            ),
          })),
        },
        selectedPathIndex: Math.max(
          0,
          Math.min(removedPathIndex, nextPaths.length - 1)
        ),
        selected: null,
        hasUnsavedChanges: true,
      };
    });
  },

  selectBuilding: (buildingId) => {
    set({
      selected: {
        type: "building",
        id: buildingId,
      },
    });
  },

  updateSelectedBuilding: (updates, tileSize) => {
    set((state) => {
      if (state.selected?.type !== "building") {
        return state;
      }

      const selectedBuildingId = state.selected.id;

      const nextBuildings = state.draftLevel.buildings.map((building) => {
        if (building.id !== selectedBuildingId) {
          return building;
        }

        return withRecalculatedBuildingCoordinates(
          {
            ...building,
            ...updates,
            gridX:
              updates.gridX === undefined
                ? building.gridX
                : Math.max(
                    0,
                    Math.min(state.draftLevel.gridSize - 1, updates.gridX)
                  ),
            gridZ:
              updates.gridZ === undefined
                ? building.gridZ
                : Math.max(
                    0,
                    Math.min(state.draftLevel.gridSize - 1, updates.gridZ)
                  ),
          },
          state.draftLevel.gridSize,
          tileSize
        );
      });

      return {
        draftLevel: {
          ...state.draftLevel,
          buildings: nextBuildings,
        },
        hasUnsavedChanges: true,
      };
    });
  },

  removeSelectedBuilding: () => {
    set((state) => {
      if (state.selected?.type !== "building") {
        return state;
      }

      const selectedBuildingId = state.selected.id;

      return {
        draftLevel: {
          ...state.draftLevel,
          buildings: state.draftLevel.buildings.filter(
            (building) => building.id !== selectedBuildingId
          ),
        },
        selected: null,
        hasUnsavedChanges: true,
      };
    });
  },

  selectWaypoint: (pathIndex, waypointIndex) => {
    set({
      selectedPathIndex: pathIndex,
      selected: {
        type: "waypoint",
        pathIndex,
        waypointIndex,
      },
    });
  },

  updateSelectedWaypoint: (tile, tileSize) => {
    set((state) => {
      if (state.selected?.type !== "waypoint") {
        return state;
      }

      const {
        pathIndex: selectedPathIndex,
        waypointIndex: selectedWaypointIndex,
      } = state.selected;

      // A waypoint over water is allowed: the crossing is bridged at load
      // (the path is elevated over the span), so the deck carries it.

      const nextWaypoint = tileToWaypoint(
        tile,
        state.draftLevel.gridSize,
        tileSize
      );

      const nextPaths = state.draftLevel.pathWaypoints.map(
        (path, pathIndex) => {
          if (pathIndex !== selectedPathIndex) {
            return path;
          }

          return path.map((waypoint, waypointIndex) =>
            waypointIndex === selectedWaypointIndex ? nextWaypoint : waypoint
          );
        }
      );

      if (
        introducesBridgeCrossing(
          state.draftLevel.pathWaypoints,
          nextPaths,
          state.draftLevel.canyons,
          state.draftLevel.waters,
          state.draftLevel.gridSize,
          tileSize
        )
      ) {
        return state;
      }

      return {
        draftLevel: {
          ...state.draftLevel,
          pathWaypoints: nextPaths,
        },
        hasUnsavedChanges: true,
      };
    });
  },

  removeSelectedWaypoint: () => {
    set((state) => {
      if (state.selected?.type !== "waypoint") {
        return state;
      }

      const {
        pathIndex: selectedPathIndex,
        waypointIndex: selectedWaypointIndex,
      } = state.selected;

      const nextPaths = state.draftLevel.pathWaypoints.map(
        (path, pathIndex) => {
          if (pathIndex !== selectedPathIndex) {
            return path;
          }

          return path.filter(
            (_waypoint, waypointIndex) =>
              waypointIndex !== selectedWaypointIndex
          );
        }
      );

      return {
        draftLevel: {
          ...state.draftLevel,
          pathWaypoints: nextPaths,
        },
        selected: null,
        hasUnsavedChanges: true,
      };
    });
  },

  handleTileAction: (tile, tileSize, pathWidth) => {
    set((state) => {
      const { activeTool, draftLevel, selectedPathIndex } = state;
      const building = draftLevel.buildings.find(
        (item) => item.gridX === tile.gridX && item.gridZ === tile.gridZ
      );
      const waterAtTile = draftLevel.waters.find(
        (item) => item.gridX === tile.gridX && item.gridZ === tile.gridZ
      );
      const waypointSelection = getWaypointSelectionForTile(
        draftLevel,
        tile,
        tileSize
      );

      if (activeTool === "select") {
        if (building) {
          return {
            selected: {
              type: "building",
              id: building.id,
            },
          };
        }

        if (waypointSelection) {
          return {
            selectedPathIndex: waypointSelection.pathIndex,
            selected: {
              type: "waypoint",
              pathIndex: waypointSelection.pathIndex,
              waypointIndex: waypointSelection.waypointIndex,
            },
          };
        }

        return {
          selected: null,
        };
      }

      if (activeTool === "erase") {
        if (building) {
          return {
            draftLevel: {
              ...draftLevel,
              buildings: draftLevel.buildings.filter(
                (item) => item.id !== building.id
              ),
            },
            selected: null,
            hasUnsavedChanges: true,
          };
        }

        if (waterAtTile) {
          return {
            draftLevel: {
              ...draftLevel,
              waters: draftLevel.waters.filter(
                (item) => item.id !== waterAtTile.id
              ),
            },
            selected: null,
            hasUnsavedChanges: true,
          };
        }

        const canyonAtTile = draftLevel.canyons.find(
          (item) => item.gridX === tile.gridX && item.gridZ === tile.gridZ
        );
        if (canyonAtTile) {
          return {
            draftLevel: {
              ...draftLevel,
              canyons: draftLevel.canyons.filter(
                (item) => item.id !== canyonAtTile.id
              ),
            },
            selected: null,
            hasUnsavedChanges: true,
          };
        }

        if (waypointSelection) {
          return {
            draftLevel: {
              ...draftLevel,
              pathWaypoints: draftLevel.pathWaypoints.map((path, pathIndex) => {
                if (pathIndex !== waypointSelection.pathIndex) {
                  return path;
                }

                return path.filter(
                  (_waypoint, waypointIndex) =>
                    waypointIndex !== waypointSelection.waypointIndex
                );
              }),
            },
            selected: null,
            hasUnsavedChanges: true,
          };
        }

        return state;
      }

      if (activeTool === "placeBuilding") {
        const placementState = getDraftTilePlacementState(
          draftLevel,
          tile.gridX,
          tile.gridZ,
          tileSize,
          pathWidth
        );

        if (placementState.isBlocked) {
          return state;
        }

        const nextBuilding = createBuildingDefaults(
          tile.gridX,
          tile.gridZ,
          draftLevel,
          tileSize
        );

        return {
          draftLevel: {
            ...draftLevel,
            buildings: [...draftLevel.buildings, nextBuilding],
          },
          selected: {
            type: "building",
            id: nextBuilding.id,
          },
          hasUnsavedChanges: true,
        };
      }

      if (activeTool === "water") {
        const placementState = getDraftTilePlacementState(
          draftLevel,
          tile.gridX,
          tile.gridZ,
          tileSize,
          pathWidth
        );

        if (placementState.isOnPath) {
          return state;
        }

        const hasWater = placementState.isWater;
        const nextWaters = hasWater
          ? draftLevel.waters.filter(
              (w) => !(w.gridX === tile.gridX && w.gridZ === tile.gridZ)
            )
          : [
              ...draftLevel.waters,
              createWaterDefaults(
                tile.gridX,
                tile.gridZ,
                draftLevel,
                get().waterVariant
              ),
            ];

        return {
          draftLevel: {
            ...draftLevel,
            waters: filterWatersToGrid(nextWaters, draftLevel.gridSize),
          },
          hasUnsavedChanges: true,
        };
      }

      if (activeTool === "canyon") {
        const placementState = getDraftTilePlacementState(
          draftLevel,
          tile.gridX,
          tile.gridZ,
          tileSize,
          pathWidth
        );

        if (placementState.isOnPath || placementState.isOccupiedByBuilding) {
          return state;
        }

        const hasCanyon = draftLevel.canyons.some(
          (c) => c.gridX === tile.gridX && c.gridZ === tile.gridZ
        );
        const nextCanyons = hasCanyon
          ? draftLevel.canyons.filter(
              (c) => !(c.gridX === tile.gridX && c.gridZ === tile.gridZ)
            )
          : [
              ...draftLevel.canyons,
              createCanyonDefaults(tile.gridX, tile.gridZ, draftLevel),
            ];

        return {
          draftLevel: {
            ...draftLevel,
            canyons: filterCanyonsToGrid(nextCanyons, draftLevel.gridSize),
          },
          hasUnsavedChanges: true,
        };
      }

      const nextWaypoint = tileToWaypoint(tile, draftLevel.gridSize, tileSize);
      const ensuredPaths = ensurePathExists(
        draftLevel.pathWaypoints,
        selectedPathIndex
      );
      const currentPath = ensuredPaths[selectedPathIndex] ?? [];

      if (activeTool === "drawPath") {
        const previousWaypoint = currentPath[currentPath.length - 1];
        if (
          previousWaypoint &&
          previousWaypoint.x === nextWaypoint.x &&
          previousWaypoint.z === nextWaypoint.z
        ) {
          return state;
        }

        const nextPaths = ensuredPaths.map((path, pathIndex) =>
          pathIndex === selectedPathIndex ? [...path, nextWaypoint] : path
        );
        if (
          introducesBridgeCrossing(
            ensuredPaths,
            nextPaths,
            draftLevel.canyons,
            draftLevel.waters,
            draftLevel.gridSize,
            tileSize
          )
        ) {
          return state;
        }

        return {
          draftLevel: {
            ...draftLevel,
            pathWaypoints: nextPaths,
          },
          selected: {
            type: "waypoint",
            pathIndex: selectedPathIndex,
            waypointIndex: nextPaths[selectedPathIndex].length - 1,
          },
          hasUnsavedChanges: true,
        };
      }

      if (activeTool === "setSpawn") {
        const nextPath =
          currentPath.length === 0
            ? [nextWaypoint]
            : [nextWaypoint, ...currentPath.slice(1)];

        const nextPaths = ensuredPaths.map((path, pathIndex) =>
          pathIndex === selectedPathIndex ? nextPath : path
        );

        if (
          introducesBridgeCrossing(
            ensuredPaths,
            nextPaths,
            draftLevel.canyons,
            draftLevel.waters,
            draftLevel.gridSize,
            tileSize
          )
        ) {
          return state;
        }

        return {
          draftLevel: {
            ...draftLevel,
            pathWaypoints: nextPaths,
          },
          selected: {
            type: "waypoint",
            pathIndex: selectedPathIndex,
            waypointIndex: 0,
          },
          hasUnsavedChanges: true,
        };
      }

      if (activeTool === "setBase") {
        const nextPath =
          currentPath.length === 0
            ? [nextWaypoint]
            : currentPath.length === 1
              ? [currentPath[0], nextWaypoint]
              : [...currentPath.slice(0, -1), nextWaypoint];

        const nextPaths = ensuredPaths.map((path, pathIndex) =>
          pathIndex === selectedPathIndex ? nextPath : path
        );

        if (
          introducesBridgeCrossing(
            ensuredPaths,
            nextPaths,
            draftLevel.canyons,
            draftLevel.waters,
            draftLevel.gridSize,
            tileSize
          )
        ) {
          return state;
        }

        return {
          draftLevel: {
            ...draftLevel,
            pathWaypoints: nextPaths,
          },
          selected: {
            type: "waypoint",
            pathIndex: selectedPathIndex,
            waypointIndex: nextPath.length - 1,
          },
          hasUnsavedChanges: true,
        };
      }

      return state;
    });
  },

  addWave: () => {
    set((state) => ({
      draftLevel: {
        ...state.draftLevel,
        waveConfigs: [
          ...state.draftLevel.waveConfigs,
          {
            totalEnemies: 0,
            enemies: [],
          },
        ],
      },
      hasUnsavedChanges: true,
    }));
  },

  removeWave: (waveIndex) => {
    set((state) => ({
      draftLevel: {
        ...state.draftLevel,
        waveConfigs: state.draftLevel.waveConfigs.filter(
          (_wave, index) => index !== waveIndex
        ),
      },
      hasUnsavedChanges: true,
    }));
  },

  addWaveEnemyGroup: (waveIndex) => {
    set((state) => {
      const nextWaveConfigs = state.draftLevel.waveConfigs.map(
        (wave, index) => {
          if (index !== waveIndex) {
            return wave;
          }

          const nextWave = {
            ...wave,
            enemies: [
              ...wave.enemies,
              {
                type: "basic" as EnemyType,
                count: 1,
                spawnInterval: 1,
              },
            ],
          };

          return {
            ...nextWave,
            totalEnemies: computeWaveTotalEnemies(nextWave),
          };
        }
      );

      return {
        draftLevel: {
          ...state.draftLevel,
          waveConfigs: nextWaveConfigs,
        },
        hasUnsavedChanges: true,
      };
    });
  },

  updateWaveEnemyGroup: (waveIndex, enemyGroupIndex, updates) => {
    set((state) => {
      const nextWaveConfigs = state.draftLevel.waveConfigs.map(
        (wave, index) => {
          if (index !== waveIndex) {
            return wave;
          }

          const nextWave = {
            ...wave,
            enemies: wave.enemies.map((enemyGroup, indexInWave) =>
              indexInWave === enemyGroupIndex
                ? {
                    ...enemyGroup,
                    ...updates,
                    count:
                      updates.count === undefined
                        ? enemyGroup.count
                        : Math.max(0, updates.count),
                    spawnInterval:
                      updates.spawnInterval === undefined
                        ? enemyGroup.spawnInterval
                        : Math.max(0.1, updates.spawnInterval),
                  }
                : enemyGroup
            ),
          };

          return {
            ...nextWave,
            totalEnemies: computeWaveTotalEnemies(nextWave),
          };
        }
      );

      return {
        draftLevel: {
          ...state.draftLevel,
          waveConfigs: nextWaveConfigs,
        },
        hasUnsavedChanges: true,
      };
    });
  },

  removeWaveEnemyGroup: (waveIndex, enemyGroupIndex) => {
    set((state) => {
      const nextWaveConfigs = state.draftLevel.waveConfigs.map(
        (wave, index) => {
          if (index !== waveIndex) {
            return wave;
          }

          const nextWave = {
            ...wave,
            enemies: wave.enemies.filter(
              (_enemyGroup, indexInWave) => indexInWave !== enemyGroupIndex
            ),
          };

          return {
            ...nextWave,
            totalEnemies: computeWaveTotalEnemies(nextWave),
          };
        }
      );

      return {
        draftLevel: {
          ...state.draftLevel,
          waveConfigs: nextWaveConfigs,
        },
        hasUnsavedChanges: true,
      };
    });
  },

  /** Validate the draft level with the shared rules and store the issues. */
  validateDraftLevel: (tileSize: number) => {
    const validationIssues = validateLevel(get().draftLevel, tileSize);
    set({ validationIssues });
    return validationIssues.length === 0;
  },

  clearValidationIssues: () => {
    set({ validationIssues: [] });
  },

  setWaterVariant: (variant) => {
    set({ waterVariant: variant });
  },

  rotateWaterVariant: () => {
    set((state) => {
      const next = WATER_VARIANT_ROTATION[state.waterVariant];
      if (!next) return state;
      return { waterVariant: next };
    });
  },
}));

/**
 * Per-tile primitive hover flag for the editor. `hoveredTile` is a fresh
 * object on every `setHoveredTile`, so a tile that compares its own cell
 * against a boolean selector re-renders only when the cursor crosses it
 * instead of the whole tile grid on every pointer move.
 */
export const createEditorTileHoveredSelector =
  (gridX: number, gridZ: number) =>
  (state: LevelEditorStore) =>
    state.hoveredTile?.gridX === gridX && state.hoveredTile?.gridZ === gridZ;
