import type { LevelConfigData } from "../../game/configs/levelConfig";
import type { TileData } from "../../game/types/utils";
import { waypointToTile } from "../../game/level/grid";
import { placeBuilding, removeBuilding } from "./buildings";
import { editLevel, type Draft, type Patch } from "./draft";
import { editWaypoint, removeWaypoint } from "./paths";
import {
  getDraftTilePlacementState,
  toggleCanyon,
  toggleWater,
} from "./terrain";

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

export const tileAction = (
  state: Draft,
  tile: TileData,
  tileSize: number,
  pathWidth: number,
  color: string
): Patch => {
  const { activeTool, draftLevel: level } = state;
  const matches = (item: TileData) =>
    item.gridX === tile.gridX && item.gridZ === tile.gridZ;
  if (activeTool === "select" || activeTool === "erase") {
    const building = level.buildings.find(matches);
    const point = getWaypointSelectionForTile(level, tile, tileSize);
    if (activeTool === "select") {
      if (building) return { selected: { type: "building", id: building.id } };
      if (point)
        return {
          selectedPathIndex: point.pathIndex,
          selected: { type: "waypoint", ...point },
        };
      return { selected: null };
    }
    if (building) return removeBuilding(state, building.id);
    const water = level.waters.find(matches);
    if (water)
      return {
        ...editLevel(state, {
          waters: level.waters.filter((w) => w.id !== water.id),
        }),
        selected: null,
      };
    const canyon = level.canyons.find(matches);
    if (canyon)
      return {
        ...editLevel(state, {
          canyons: level.canyons.filter((c) => c.id !== canyon.id),
        }),
        selected: null,
      };
    return point
      ? removeWaypoint(state, point.pathIndex, point.waypointIndex)
      : state;
  }
  if (
    activeTool === "drawPath" ||
    activeTool === "setSpawn" ||
    activeTool === "setBase"
  )
    return editWaypoint(state, tile, tileSize, activeTool);
  const placement = getDraftTilePlacementState(
    level,
    tile.gridX,
    tile.gridZ,
    tileSize,
    pathWidth
  );
  if (activeTool === "placeBuilding")
    return placement.isBlocked
      ? state
      : placeBuilding(state, tile, tileSize, color);
  if (placement.isOnPath) return state;
  if (activeTool === "water")
    return toggleWater(state, tile, placement.isWater, color);
  return placement.isOccupiedByBuilding ? state : toggleCanyon(state, tile);
};
