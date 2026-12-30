import { Ray, Sphere, Vector3 } from "three";

import { flatFieldToGridCell } from "../../game/level/grid";
import { GROUND_POLE_EPSILON } from "../../game/level/planetSurfaceMapping";
import { CANON_BASIN_DEPTH, type CanyonWorldBBox } from "../../game/level/canyonBridges";

// Free bail: a ray origin at or below the pole plane cannot hit the board.
const POLE_HEIGHT = -GROUND_POLE_EPSILON;

// Gnomonic inverse of the board's mapping — the exact undo. `null` for points
// at the sphere equator (ray parallel to the field).
const spherePointToFlatField = (
  point: { x: number; y: number; z: number },
  center: { x: number; y: number; z: number },
  radius: number
): { x: number; z: number } | null => {
  const dirY = point.y - center.y;
  if (Math.abs(dirY) < 1e-9) return null;
  const scale = radius / dirY;
  return {
    x: center.x + (point.x - center.x) * scale,
    z: center.z + (point.z - center.z) * scale,
  };
};

// Module-scratch objects: a pointer move allocates nothing.
const scratchRay = new Ray();
const boardSphere = new Sphere();
const bowlSphere = new Sphere();
const scratchPoint = new Vector3();

/**
 * The cell under a pointer ray, from the analytic sphere hit (never the pick
 * mesh's triangles). Over the canyon the surface is carved away, so the resolver
 * re-intersects with the bowl (board sphere translated down by
 * `CANON_BASIN_DEPTH`) and uses the bowl hit's cell — but only while both hits
 * land inside the canyon rectangle; a bowl hit outside it is below the terrain,
 * so the surface cell wins. `null` on a miss or a hit past the field edge.
 */
export const resolveBoardPickCell = (
  ray: Ray,
  radius: number,
  gridSize: number,
  tileSize: number,
  canyonBBox: CanyonWorldBBox | null
): { gridX: number; gridZ: number } | null => {
  if (ray.origin.y <= POLE_HEIGHT) return null;

  const centerY = -radius - GROUND_POLE_EPSILON;
  boardSphere.center.set(0, centerY, 0);
  boardSphere.radius = radius;
  scratchRay.copy(ray);

  const boardPoint = scratchRay.intersectSphere(boardSphere, scratchPoint);
  if (!boardPoint) return null;
  const boardPointY = boardPoint.y;

  const flat = spherePointToFlatField(boardPoint, boardSphere.center, radius);
  if (!flat) return null;
  const cell = flatFieldToGridCell(flat.x, flat.z, gridSize, tileSize);
  if (!cell) return null;

  if (canyonBBox) {
    const surfaceInCanyon =
      flat.x >= canyonBBox.minX &&
      flat.x <= canyonBBox.maxX &&
      flat.z >= canyonBBox.minZ &&
      flat.z <= canyonBBox.maxZ;
    if (surfaceInCanyon) {
      bowlSphere.center.set(0, centerY - CANON_BASIN_DEPTH, 0);
      bowlSphere.radius = radius;
      const bowlPoint = scratchRay.intersectSphere(bowlSphere, scratchPoint);
      if (bowlPoint && bowlPoint.y < boardPointY - 1e-4) {
        const bowlFlat = spherePointToFlatField(
          bowlPoint,
          bowlSphere.center,
          radius
        );
        const bowlInCanyon =
          bowlFlat !== null &&
          bowlFlat.x >= canyonBBox.minX &&
          bowlFlat.x <= canyonBBox.maxX &&
          bowlFlat.z >= canyonBBox.minZ &&
          bowlFlat.z <= canyonBBox.maxZ;
        if (bowlInCanyon) {
          const bowlCell = flatFieldToGridCell(
            bowlFlat.x,
            bowlFlat.z,
            gridSize,
            tileSize
          );
          if (bowlCell) return bowlCell;
        }
      }
    }
  }

  return cell;
};
