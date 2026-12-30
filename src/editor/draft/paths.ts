import type { TileData } from "../../game/types/utils";
import { tileToWaypoint } from "../../game/level/grid";
import { findBridgeCrossings } from "../../game/level/canyonBridges";
import { editLevel, type Draft, type Patch } from "./draft";

export const addPath = (state: Draft): Patch => {
  const paths = state.draftLevel.pathWaypoints;
  return {
    ...editLevel(state, { pathWaypoints: [...paths, []] }),
    selectedPathIndex: paths.length,
    selected: { type: "path", pathIndex: paths.length },
  };
};

export const removeSelectedPath = (state: Draft): Patch => {
  const removedPathIndex = state.selectedPathIndex;
  if (!state.draftLevel.pathWaypoints[removedPathIndex]) {
    return state;
  }

  // Deletion is refused while any group still targets this path.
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
      // Re-index pins that targeted later paths.
      waveConfigs: state.draftLevel.waveConfigs.map((wave) => ({
        ...wave,
        enemies: wave.enemies.map((group) =>
          group.pathIndex !== undefined && group.pathIndex > removedPathIndex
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
};

export const removeWaypoint = (
  state: Draft,
  pathIndex: number,
  waypointIndex: number
): Patch => {
  const paths = state.draftLevel.pathWaypoints;
  if (!paths[pathIndex]?.[waypointIndex]) return state;
  const pathWaypoints = paths.map((path, i) =>
    i === pathIndex ? path.filter((_, j) => j !== waypointIndex) : path
  );
  return { ...editLevel(state, { pathWaypoints }), selected: null };
};

export const editWaypoint = (
  state: Draft,
  tile: TileData,
  tileSize: number,
  mode: "drawPath" | "setSpawn" | "setBase" | "move"
): Patch => {
  const { selected, draftLevel } = state;
  const moving =
    mode === "move" && selected?.type === "waypoint" ? selected : null;
  if (mode === "move" && !moving) return state;
  const pathIndex = moving?.pathIndex ?? state.selectedPathIndex;
  const { pathWaypoints: paths, canyons, waters, gridSize } = draftLevel;
  if (pathIndex < 0 || pathIndex > paths.length) return state;
  const path = paths[pathIndex] ?? [];
  if (moving && !path[moving.waypointIndex]) return state;
  const waypoint = tileToWaypoint(tile, gridSize, tileSize);
  const last = path[path.length - 1];
  if (mode === "drawPath" && last?.x === waypoint.x && last.z === waypoint.z)
    return state;

  let waypointIndex = moving?.waypointIndex ?? path.length;
  if (mode === "setSpawn") waypointIndex = 0;
  if (mode === "setBase" && path.length > 1) waypointIndex = path.length - 1;
  const nextPath = [...path];
  nextPath[waypointIndex] = waypoint;
  const pathWaypoints = [...paths];
  pathWaypoints[pathIndex] = nextPath;
  const crossings = (candidate: typeof paths) =>
    findBridgeCrossings(candidate, canyons, waters, gridSize, tileSize).length;
  if (crossings(pathWaypoints) > crossings(paths)) return state;
  return {
    ...editLevel(state, { pathWaypoints }),
    selected: { type: "waypoint", pathIndex, waypointIndex },
  };
};
