import type { WaterBodyConfig } from "../core/types/game";
import { tileToWorldCoordinate } from "./levelEditor";
import { flatFieldToSphereSurface } from "./planetSurfaceMapping";

/**
 * The depth of a water pool's basin: how far below the surrounding land (the
 * planet surface) its flat floor sits. Shallow by design — the pool reads as a
 * recess in the ground the water fills, not a lake carved into the planet.
 * The water's trough (its mid-swell top minus the swell) stays above the
 * floor, so the basin shows as a thin wet band around the shore.
 */
export const WATER_BASIN_DEPTH = 0.08;

/**
 * The width of the basin's bank: the S-curve rise from the flat floor to the
 * surface, measured outward from the pool's edge. The bank sits under the
 * neighboring land tiles (sealing the cut in the ground sphere); the visible
 * rim is the tiles' own front faces.
 */
export const WATER_BASIN_RIM_FADE = 0.15;

/**
 * The world-space XZ bounding box of one water pool, exactly (no margin): the
 * minimum and maximum world edges of the pool's cells. The basin floor is flat
 * inside this rectangle and eases to the surface over `WATER_BASIN_RIM_FADE`
 * outside it (`sampleWaterFloorY`); the ground sphere is cut by the rectangle
 * grown by that width (`getWaterBasinCapBBox`), so the cap's rim and the
 * hole's rim share one edge.
 */
export type WaterPoolBBox = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/**
 * The world XZ bounding boxes of every water pool (one per contiguous group
 * of water tiles). Pools that share an edge — or even only a corner — get one
 * combined box, so one pool always yields one basin, one cut, and one bowl.
 * Levels without water yield no boxes.
 */
export const getWaterPoolBBoxes = (
  waters: WaterBodyConfig[],
  gridSize: number,
  tileSize: number
): WaterPoolBBox[] => {
  if (waters.length === 0) return [];

  const inBounds = (x: number, z: number) =>
    x >= 0 && x < gridSize && z >= 0 && z < gridSize;

  // The pool's cells by index, so the BFS membership test is O(1).
  const cellKeys = new Set<number>();
  const starts: Array<{ gridX: number; gridZ: number }> = [];
  for (const water of waters) {
    if (!inBounds(water.gridX, water.gridZ)) continue;
    const key = water.gridZ * gridSize + water.gridX;
    if (cellKeys.has(key)) continue;
    cellKeys.add(key);
    starts.push({ gridX: water.gridX, gridZ: water.gridZ });
  }
  if (cellKeys.size === 0) return [];

  const boxes: WaterPoolBBox[] = [];
  const visited = new Set<number>();
  for (const start of starts) {
    const startKey = start.gridZ * gridSize + start.gridX;
    if (visited.has(startKey)) continue;

    const queue: Array<[number, number]> = [[start.gridX, start.gridZ]];
    visited.add(startKey);
    let minGX = Infinity;
    let maxGX = -Infinity;
    let minGZ = Infinity;
    let maxGZ = -Infinity;
    while (queue.length > 0) {
      const [x, z] = queue.shift()!;
      minGX = Math.min(minGX, x);
      maxGX = Math.max(maxGX, x);
      minGZ = Math.min(minGZ, z);
      maxGZ = Math.max(maxGZ, z);
      for (const [nx, nz] of [
        [x + 1, z],
        [x - 1, z],
        [x, z + 1],
        [x, z - 1],
      ] as Array<[number, number]>) {
        if (!inBounds(nx, nz)) continue;
        const nKey = nz * gridSize + nx;
        if (!cellKeys.has(nKey) || visited.has(nKey)) continue;
        visited.add(nKey);
        queue.push([nx, nz]);
      }
    }

    boxes.push({
      minX: tileToWorldCoordinate(minGX, gridSize, tileSize) - tileSize / 2,
      maxX: tileToWorldCoordinate(maxGX, gridSize, tileSize) + tileSize / 2,
      minZ: tileToWorldCoordinate(minGZ, gridSize, tileSize) - tileSize / 2,
      maxZ: tileToWorldCoordinate(maxGZ, gridSize, tileSize) + tileSize / 2,
    });
  }

  return boxes;
};

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * The world Y of a pool's basin floor at a world XZ point (the cap's height
 * there). Inside the pool rectangle the floor is flat at the full depth below
 * the planet surface; outward from the rectangle's edge it rises back to the
 * surface over `WATER_BASIN_RIM_FADE` with an S-curve (tangent to the land at
 * the edge, tangent to the floor at the bottom) — a flat-bottomed basin with
 * sloped banks, sealed under the neighboring land tiles. Outside the
 * rectangle plus the bank it equals the surface exactly (depth 0).
 */
export const sampleWaterFloorY = (
  x: number,
  z: number,
  bbox: WaterPoolBBox,
  radius: number
): number => {
  const distFromEdgeX = Math.max(
    Math.abs(x - (bbox.minX + bbox.maxX) / 2) - (bbox.maxX - bbox.minX) / 2,
    0
  );
  const distFromEdgeZ = Math.max(
    Math.abs(z - (bbox.minZ + bbox.maxZ) / 2) - (bbox.maxZ - bbox.minZ) / 2,
    0
  );
  const distFromEdge = Math.max(distFromEdgeX, distFromEdgeZ);
  const depth =
    WATER_BASIN_DEPTH * smoothstep(WATER_BASIN_RIM_FADE, 0, distFromEdge);
  const { surfacePoint } = flatFieldToSphereSurface(x, z, radius);
  return surfacePoint.y - depth;
};

/**
 * The world XZ rectangle (expanded by the bank width) over which the basin
 * cap is built, so the cap's rim lands exactly where the S-curve has eased to
 * the surface — the hole cut in the ground sphere has to match it.
 */
export const getWaterBasinCapBBox = (bbox: WaterPoolBBox): WaterPoolBBox => ({
  minX: bbox.minX - WATER_BASIN_RIM_FADE,
  maxX: bbox.maxX + WATER_BASIN_RIM_FADE,
  minZ: bbox.minZ - WATER_BASIN_RIM_FADE,
  maxZ: bbox.maxZ + WATER_BASIN_RIM_FADE,
});
