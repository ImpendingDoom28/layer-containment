import type { PathWaypoint } from "../types/game";
import { withCache } from "../../shared/withCache";

export type PathSegment = {
  p1: PathWaypoint;
  p2: PathWaypoint;
  length: number;
  startProgress: number;
};

export type RenderPathSegment = {
  start: PathWaypoint;
  end: PathWaypoint;
  dx: number;
  dz: number;
  length: number;
  centerX: number;
  centerZ: number;
  yaw: number;
};

export const getPathSegmentYaw = (dx: number, dz: number) => {
  return Math.atan2(-dz, dx);
};

// Points the base's entrance (local +Z) at the path's approach direction.
export const getEndBuildingYaw = (dx: number, dz: number): number => {
  return Math.atan2(dx, dz);
};

export const getPathRenderSegments = (
  pathWaypoints: PathWaypoint[]
): RenderPathSegment[] => {
  return pathWaypoints.slice(0, -1).map((waypoint, index) => {
    const nextWaypoint = pathWaypoints[index + 1];
    const dx = nextWaypoint.x - waypoint.x;
    const dz = nextWaypoint.z - waypoint.z;

    return {
      start: waypoint,
      end: nextWaypoint,
      dx,
      dz,
      length: Math.hypot(dx, dz),
      centerX: waypoint.x + dx / 2,
      centerZ: waypoint.z + dz / 2,
      yaw: getPathSegmentYaw(dx, dz),
    };
  });
};

/**
 * Total path length. Cached per `path` identity: zustand keeps the same
 * array for a level's lifetime, and a WeakMap reclaims abandoned levels.
 */
export const getPathLength = withCache((path: PathWaypoint[]): number => {
  let length = 0;
  for (let i = 0; i < path.length - 1; i++) {
    length += Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
  }
  return length;
});

export function isAtPathEnd(
  progress: number,
  threshold: number = 0.99
): boolean {
  return progress >= threshold;
}

export function pointToLineSegmentDistance(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lengthSq = dx * dx + dz * dz;

  if (lengthSq === 0) {
    const distX = px - x1;
    const distZ = pz - z1;
    return Math.hypot(distX, distZ);
  }

  const t = Math.max(
    0,
    Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lengthSq)
  );

  const closestX = x1 + t * dx;
  const closestZ = z1 + t * dz;

  const distX = px - closestX;
  const distZ = pz - closestZ;
  return Math.hypot(distX, distZ);
}

export function getPositionAlongPath(
  progress: number,
  pathWaypoints: PathWaypoint[]
): PathWaypoint {
  if (progress <= 0) return { ...pathWaypoints[0] };
  if (progress >= 1) return { ...pathWaypoints[pathWaypoints.length - 1] };

  const segments: PathSegment[] = [];
  let totalLength = 0;

  for (let i = 0; i < pathWaypoints.length - 1; i++) {
    const p1 = pathWaypoints[i];
    const p2 = pathWaypoints[i + 1];
    const dx = p2.x - p1.x;
    const dz = p2.z - p1.z;
    const length = Math.hypot(dx, dz);
    segments.push({ p1, p2, length, startProgress: totalLength });
    totalLength += length;
  }

  const targetDistance = progress * totalLength;
  let currentDistance = 0;

  for (const segment of segments) {
    if (targetDistance <= currentDistance + segment.length) {
      const segmentProgress =
        (targetDistance - currentDistance) / segment.length;
      return {
        x: segment.p1.x + (segment.p2.x - segment.p1.x) * segmentProgress,
        y: segment.p1.y + (segment.p2.y - segment.p1.y) * segmentProgress,
        z: segment.p1.z + (segment.p2.z - segment.p1.z) * segmentProgress,
      };
    }
    currentDistance += segment.length;
  }

  return { ...pathWaypoints[pathWaypoints.length - 1] };
}

export function isPointInTile(
  pointX: number,
  pointZ: number,
  tileCenterX: number,
  tileCenterZ: number,
  halfTile: number
): boolean {
  return (
    pointX >= tileCenterX - halfTile &&
    pointX <= tileCenterX + halfTile &&
    pointZ >= tileCenterZ - halfTile &&
    pointZ <= tileCenterZ + halfTile
  );
}

/**
 * Whether a grid tile intersects the path. Cached per `pathWaypoints`
 * identity; without the cache this was the single hottest function in the
 * CPU profile.
 */
export const isGridTileOnPath = withCache(
  (
    pathWaypoints: PathWaypoint[][],
    gridX: number,
    gridZ: number,
    gridOffset: number,
    tileSize: number,
    pathWidth: number
  ): boolean => {
    const tileCenterX = gridOffset + gridX + tileSize / 2;
    const tileCenterZ = gridOffset + gridZ + tileSize / 2;

    const halfTile = tileSize / 2;

    // A waypoint inside the tile is enough.
    for (const path of pathWaypoints) {
      for (const waypoint of path) {
        if (
          isPointInTile(
            waypoint.x,
            waypoint.z,
            tileCenterX,
            tileCenterZ,
            halfTile
          )
        ) {
          return true;
        }
      }
    }

    const tileCorners = [
      { x: tileCenterX - halfTile, z: tileCenterZ - halfTile },
      { x: tileCenterX + halfTile, z: tileCenterZ - halfTile },
      { x: tileCenterX - halfTile, z: tileCenterZ + halfTile },
      { x: tileCenterX + halfTile, z: tileCenterZ + halfTile },
      { x: tileCenterX, z: tileCenterZ },
    ];

    for (const element of pathWaypoints) {
      for (let i = 0; i < element.length - 1; i++) {
        const p1 = element[i];
        const p2 = element[i + 1];

        for (const corner of tileCorners) {
          const distance = pointToLineSegmentDistance(
            corner.x,
            corner.z,
            p1.x,
            p1.z,
            p2.x,
            p2.z
          );

          if (distance <= pathWidth / 2) {
            return true;
          }
        }
      }
    }

    return false;
  }
);

export const getPositionAlongMultiplePaths = (
  paths: PathWaypoint[][],
  pathIndex: number,
  progress: number
): PathWaypoint => {
  const path = paths[pathIndex];
  if (!path || path.length === 0) {
    return { x: 0, y: 0, z: 0 };
  }

  return getPositionAlongPath(progress, path);
};

/** Unit direction the path travels at a progress fraction; falls back to +x. */
export const getPathDirection = (
  path: PathWaypoint[],
  progress: number
): { x: number; z: number } => {
  if (!path || path.length < 2) return { x: 1, z: 0 };
  if (progress <= 0) {
    const dx = path[1].x - path[0].x;
    const dz = path[1].z - path[0].z;
    const len = Math.hypot(dx, dz);
    return len < 1e-12 ? { x: 1, z: 0 } : { x: dx / len, z: dz / len };
  }
  if (progress >= 1) {
    const last = path.length - 1;
    const dx = path[last].x - path[last - 1].x;
    const dz = path[last].z - path[last - 1].z;
    const len = Math.hypot(dx, dz);
    return len < 1e-12 ? { x: 1, z: 0 } : { x: dx / len, z: dz / len };
  }

  const totalLength = getPathLength(path);
  if (totalLength < 1e-12) return { x: 1, z: 0 };

  let targetDistance = progress * totalLength;
  for (let i = 0; i < path.length - 1; i++) {
    const dx = path[i + 1].x - path[i].x;
    const dz = path[i + 1].z - path[i].z;
    const length = Math.hypot(dx, dz);
    if (targetDistance <= length || i === path.length - 2) {
      return length < 1e-12
        ? { x: 1, z: 0 }
        : { x: dx / length, z: dz / length };
    }
    targetDistance -= length;
  }
  return { x: 1, z: 0 };
};
