import type { WaterBodyConfig } from "../core/types/game";
import { tileToWorldCoordinate } from "./levelEditor";
import { flatFieldToSphereSurface } from "./planetSurfaceMapping";

/** Basin depth: how far below the planet surface the pool's flat floor sits. Shallow by design — the water's trough stays above the floor. */
export const WATER_BASIN_DEPTH = 0.08;

/** Bank width: the S-curve rise from floor to surface, outward from the pool's edge. The bank sits under the neighboring land tiles (sealing the cut). */
export const WATER_BASIN_RIM_FADE = 0.15;

/** Exact world-space XZ bounding box of one water pool (no margin). */
export type WaterPoolBBox = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/** World XZ bounding boxes of every water pool. Contiguous groups (sharing an edge or corner) get one combined box — one basin, cut, and bowl per pool. */
export const getWaterPoolBBoxes = (
  waters: WaterBodyConfig[],
  gridSize: number,
  tileSize: number
): WaterPoolBBox[] => {
  if (waters.length === 0) return [];

  const inBounds = (x: number, z: number) =>
    x >= 0 && x < gridSize && z >= 0 && z < gridSize;

  // Cells by index for an O(1) BFS membership test.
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

/** Basin floor Y at a world XZ point: flat at full depth inside the pool rectangle, easing to the surface over `WATER_BASIN_RIM_FADE` outside it. */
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

/** The cap's XZ rectangle (expanded by the bank width) so its rim matches the hole cut in the ground sphere. */
export const getWaterBasinCapBBox = (bbox: WaterPoolBBox): WaterPoolBBox => ({
  minX: bbox.minX - WATER_BASIN_RIM_FADE,
  maxX: bbox.maxX + WATER_BASIN_RIM_FADE,
  minZ: bbox.minZ - WATER_BASIN_RIM_FADE,
  maxZ: bbox.maxZ + WATER_BASIN_RIM_FADE,
});
