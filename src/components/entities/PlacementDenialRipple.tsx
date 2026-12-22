import { memo, useEffect, useState } from "react";

import {
  flatFieldToSphereOverlayPlanePose,
  getPlanetRadius,
} from "../../utils/planetSurfaceMapping";
import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../../core/types/enums/events";
import type {
  Building,
  PathWaypoint,
  Tower,
  UiActionDeniedData,
} from "../../core/types/game";
import {
  tileSizeSelector,
  towerHeightSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useLevelStatics } from "../../core/hooks/useLevelStatics";
import { useTowerSnapshots } from "../../core/hooks/useTowerSnapshots";
import { useNextId } from "../../core/hooks/utils/useNextId";
import { DeniedPlacementRippleFX } from "./effects/DeniedPlacementRippleFX";

// A handful of overlapping denials is the real-world ceiling.
const MAX_ACTIVE_RIPPLES = 4;
// The X floats this far above the top of whatever occupies the tile.
const X_CLEARANCE_ABOVE_TOP = 0.3;
// The portal's tier-3 height so the X clears the portal in every state.
const PORTAL_TOP_HEIGHT = 1.08;
// The base's height above the ground at the last waypoint.
const BASE_TOP_HEIGHT = 1.2;

type GridAndSize = { gridSize: number; tileSize: number };
type BlockedOccupants = {
  towers: Tower[];
  buildings: Building[];
  towerHeight: number;
  pathWaypoints: PathWaypoint[][];
};

// Recover the grid cell from the tile's flat-field position.
const gridFromWorld = (
  worldX: number,
  worldZ: number,
  { gridSize, tileSize }: GridAndSize
): { gridX: number; gridZ: number } => {
  const offset = -(gridSize * tileSize) / 2;
  return {
    gridX: Math.round(worldX - offset - tileSize / 2),
    gridZ: Math.round(worldZ - offset - tileSize / 2),
  };
};

// A waypoint's grid cell (waypoints are authored on the grid).
const gridFromWaypoint = (
  waypoint: PathWaypoint,
  { gridSize, tileSize }: GridAndSize
): { gridX: number; gridZ: number } => {
  const offset = -(gridSize * tileSize) / 2;
  return {
    gridX: Math.round(waypoint.x - offset - tileSize / 2),
    gridZ: Math.round(waypoint.z - offset - tileSize / 2),
  };
};

// Height of the tallest thing on the tile, measured from the land's top
// surface. The X floats `X_CLEARANCE_ABOVE_TOP` above it.
const blockedTileTopHeight = (
  gridX: number,
  gridZ: number,
  { towers, buildings, towerHeight, pathWaypoints }: BlockedOccupants,
  { gridSize, tileSize }: GridAndSize
): number => {
  let top = 0;
  if (towers.some((tower) => tower.gridX === gridX && tower.gridZ === gridZ)) {
    top = Math.max(top, towerHeight);
  }
  for (const building of buildings) {
    if (building.gridX === gridX && building.gridZ === gridZ) {
      top = Math.max(top, building.height);
    }
  }
  for (const path of pathWaypoints) {
    if (path.length === 0) continue;
    const portalCell = gridFromWaypoint(path[0], { gridSize, tileSize });
    const baseCell = gridFromWaypoint(path[path.length - 1], { gridSize, tileSize });
    if (
      portalCell.gridX === gridX &&
      portalCell.gridZ === gridZ
    ) {
      top = Math.max(top, PORTAL_TOP_HEIGHT);
    }
    if (baseCell.gridX === gridX && baseCell.gridZ === gridZ) {
      top = Math.max(top, BASE_TOP_HEIGHT);
    }
  }
  return top + X_CLEARANCE_ABOVE_TOP;
};

type DeniedPlacementRipple = {
  id: number;
  position: [number, number, number];
  quaternion: ReturnType<
    typeof flatFieldToSphereOverlayPlanePose
  >["quaternion"];
};

/**
 * Plays the blocked-tile denial "X" in the scene: when a tower placement is
 * denied with `blocked_tile`, a bright red "X" is stamped above the tile —
 * lifted to clear whatever occupies it. Purely view-side, one-shot, and
 * capped by `MAX_ACTIVE_RIPPLES`.
 */
export const PlacementDenialRipple = memo(() => {
  // The level's statics live on the world's `IsLevel` entity.
  const { gridSize, buildings, pathWaypoints } = useLevelStatics();
  const towers = useTowerSnapshots();
  const tileSize = useGameStore(tileSizeSelector);
  const towerHeight = useGameStore(towerHeightSelector);
  const { getNextId } = useNextId();

  const [ripples, setRipples] = useState<DeniedPlacementRipple[]>([]);
  const planetRadius = getPlanetRadius(gridSize, tileSize);

  useEffect(() => {
    const onDenied = (data: UiActionDeniedData | undefined) => {
      if (!data || data.reason !== "blocked_tile" || !data.worldPosition) {
        return;
      }
      const { gridX, gridZ } = gridFromWorld(
        data.worldPosition.x,
        data.worldPosition.z,
        { gridSize, tileSize }
      );
      const { position, quaternion } = flatFieldToSphereOverlayPlanePose(
        data.worldPosition.x,
        data.worldPosition.z,
        planetRadius,
        blockedTileTopHeight(
          gridX,
          gridZ,
          { towers, buildings, towerHeight, pathWaypoints },
          { gridSize, tileSize }
        )
      );

      setRipples((prev) => [
        ...prev.slice(-(MAX_ACTIVE_RIPPLES - 1)),
        {
          id: getNextId(),
          position: [position.x, position.y, position.z],
          quaternion,
        },
      ]);
    };

    gameEvents.on(GameEvent.UI_ACTION_DENIED, onDenied);
    return () => {
      gameEvents.off(GameEvent.UI_ACTION_DENIED, onDenied);
    };
  }, [
    planetRadius,
    gridSize,
    tileSize,
    towers,
    buildings,
    pathWaypoints,
    towerHeight,
    getNextId,
  ]);

  const onRippleComplete = (id: number) => {
    setRipples((prev) => prev.filter((ripple) => ripple.id !== id));
  };

  if (ripples.length === 0) {
    return null;
  }

  return (
    <>
      {ripples.map((ripple) => (
        <DeniedPlacementRippleFX
          key={ripple.id}
          position={ripple.position}
          quaternion={ripple.quaternion}
          tileSize={tileSize}
          onComplete={() => onRippleComplete(ripple.id)}
        />
      ))}
    </>
  );
});

PlacementDenialRipple.displayName = "PlacementDenialRipple";
