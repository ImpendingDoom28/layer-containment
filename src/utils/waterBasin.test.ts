import { describe, expect, it } from "vitest";

import type { WaterBodyConfig } from "../core/types/game";
import { flatFieldToSphereSurface, getPlanetRadius } from "./planetSurfaceMapping";
import {
  getWaterBasinCapBBox,
  getWaterPoolBBoxes,
  sampleWaterFloorY,
  WATER_BASIN_DEPTH,
  WATER_BASIN_RIM_FADE,
} from "./waterBasin";

const GRID_SIZE = 20;
const TILE_SIZE = 1;
const RADIUS = getPlanetRadius(GRID_SIZE, TILE_SIZE);

const water = (id: number, gridX: number, gridZ: number): WaterBodyConfig => ({
  id,
  gridX,
  gridZ,
  shape: "box",
  color: "scene-water",
});

const surfaceY = (x: number, z: number): number =>
  flatFieldToSphereSurface(x, z, RADIUS).surfacePoint.y;

// Cell centers: tileToWorldCoordinate(g, 20, 1) = -10 + g + 0.5, so a cell
// spans [center - 0.5, center + 0.5].

describe("getWaterPoolBBoxes (pool grouping)", () => {
  it("returns no boxes for a level without water", () => {
    expect(getWaterPoolBBoxes([], GRID_SIZE, TILE_SIZE)).toEqual([]);
  });

  it("groups an edge-connected run of tiles into one box", () => {
    const waters = [
      water(1, 14, 12),
      water(2, 15, 12),
      water(3, 16, 12),
      water(4, 15, 13),
    ];
    const boxes = getWaterPoolBBoxes(waters, GRID_SIZE, TILE_SIZE);
    expect(boxes).toHaveLength(1);
    // Tiles x14–16, z12–13: cell edges, so the pool spans world X [4, 7]
    // and Z [2, 4].
    expect(boxes[0]).toEqual({ minX: 4, maxX: 7, minZ: 2, maxZ: 4 });
  });

  it("groups an L-shape into one box", () => {
    const waters = [water(1, 5, 5), water(2, 6, 5), water(3, 6, 6)];
    const boxes = getWaterPoolBBoxes(waters, GRID_SIZE, TILE_SIZE);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toEqual({ minX: -5, maxX: -3, minZ: -5, maxZ: -3 });
  });

  it("keeps edge-disconnected pools as separate boxes", () => {
    const waters = [water(1, 10, 10), water(2, 12, 10), water(3, 12, 11)];
    const boxes = getWaterPoolBBoxes(waters, GRID_SIZE, TILE_SIZE);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toEqual({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 });
    expect(boxes[1]).toEqual({ minX: 2, maxX: 3, minZ: 0, maxZ: 2 });
  });

  it("keeps corner-touching pools separate (edge connectivity only)", () => {
    // Tiles (5,5) and (6,6) share only a corner point.
    const waters = [water(1, 5, 5), water(2, 6, 6)];
    const boxes = getWaterPoolBBoxes(waters, GRID_SIZE, TILE_SIZE);
    expect(boxes).toHaveLength(2);
  });

  it("ignores out-of-bounds cells and duplicate entries", () => {
    const waters = [
      water(1, 10, 10),
      water(2, 10, 10),
      water(3, GRID_SIZE, 10),
    ];
    const boxes = getWaterPoolBBoxes(waters, GRID_SIZE, TILE_SIZE);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toEqual({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 });
  });
});

describe("sampleWaterFloorY (basin floor profile)", () => {
  // The pool rectangle from the edge-connected test above: [4, 7] x [2, 4].
  const bbox = { minX: 4, maxX: 7, minZ: 2, maxZ: 4 };

  it("sits at the full depth below the surface inside the pool", () => {
    for (const [x, z] of [
      [5.5, 3],
      [4.01, 2.01],
      [6.99, 3.99],
    ]) {
      const floorY = sampleWaterFloorY(x, z, bbox, RADIUS);
      expect(floorY).toBeCloseTo(surfaceY(x, z) - WATER_BASIN_DEPTH, 6);
    }
  });

  it("equals the surface exactly beyond the bank (rectangle + rim fade)", () => {
    const beyondX = bbox.maxX + WATER_BASIN_RIM_FADE + 0.01;
    const beyondZ = bbox.maxZ + WATER_BASIN_RIM_FADE + 0.01;
    expect(sampleWaterFloorY(beyondX, 3, bbox, RADIUS)).toBeCloseTo(
      surfaceY(beyondX, 3),
      6
    );
    expect(sampleWaterFloorY(5.5, beyondZ, bbox, RADIUS)).toBeCloseTo(
      surfaceY(5.5, beyondZ),
      6
    );
  });

  it("rises monotonically from the flat floor to the surface over the bank", () => {
    let previousDepth = Infinity;
    for (let d = 0; d <= WATER_BASIN_RIM_FADE + 1e-9; d += 0.01) {
      const x = bbox.maxX + d;
      const depth = surfaceY(x, 3) - sampleWaterFloorY(x, 3, bbox, RADIUS);
      expect(depth).toBeLessThanOrEqual(previousDepth + 1e-9);
      previousDepth = depth;
    }
    // At the pool edge the bank is at full depth; at the rim fade it is 0.
    expect(
      surfaceY(bbox.maxX, 3) - sampleWaterFloorY(bbox.maxX, 3, bbox, RADIUS)
    ).toBeCloseTo(WATER_BASIN_DEPTH, 6);
    expect(
      surfaceY(bbox.maxX + WATER_BASIN_RIM_FADE, 3) -
        sampleWaterFloorY(bbox.maxX + WATER_BASIN_RIM_FADE, 3, bbox, RADIUS)
    ).toBeCloseTo(0, 6);
  });
});

describe("getWaterBasinCapBBox (cut rectangle)", () => {
  it("expands the pool rectangle by the bank width on every side", () => {
    const bbox = { minX: 4, maxX: 7, minZ: 2, maxZ: 4 };
    expect(getWaterBasinCapBBox(bbox)).toEqual({
      minX: 4 - WATER_BASIN_RIM_FADE,
      maxX: 7 + WATER_BASIN_RIM_FADE,
      minZ: 2 - WATER_BASIN_RIM_FADE,
      maxZ: 4 + WATER_BASIN_RIM_FADE,
    });
  });
});
