import { BufferGeometry, Float32BufferAttribute } from "three";

import { flatFieldToSphereSurface } from "./planetSurfaceMapping";

// Vertex grid resolution of the bowl: the floor is a smooth curve, so it needs
// enough vertices to round (a handful of quads could only tilt like a tile).
const GRID_SEGMENTS = 40;
// Skirt resolution along each perimeter edge: the wall follows the sphere's
// curvature, so it needs enough points to track the surface and the floor.
const SKIRT_SEGMENTS = 24;

export type BasinBBox = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

// The fine grid over the basin cap (every vertex on the floor sampler),
// fan-triangulated. The cap is a rectangle, so the grid is a plain square
// mesh whose vertices the sampler drops below the surface.
export const buildBasinBowlGrid = (
  capBBox: BasinBBox,
  sampleFloorY: (x: number, z: number) => number
): { positions: number[]; indices: number[] } => {
  const positions: number[] = [];
  const cols = GRID_SEGMENTS + 1;
  for (let j = 0; j < cols; j++) {
    for (let i = 0; i < cols; i++) {
      const x =
        capBBox.minX + (i / GRID_SEGMENTS) * (capBBox.maxX - capBBox.minX);
      const z =
        capBBox.minZ + (j / GRID_SEGMENTS) * (capBBox.maxZ - capBBox.minZ);
      positions.push(x, sampleFloorY(x, z), z);
    }
  }

  const indices: number[] = [];
  for (let j = 0; j < GRID_SEGMENTS; j++) {
    for (let i = 0; i < GRID_SEGMENTS; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, d, b, a, c, d);
    }
  }
  return { positions, indices };
};

// The perimeter of the rectangle as an ordered, closed CCW loop (from above),
// sampled at SKIRT_SEGMENTS per edge. The first vertex of each edge is the
// corner; the last is the next corner, so consecutive samples are adjacent.
const buildPerimeter = (bbox: BasinBBox): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  const edge = (x0: number, z0: number, x1: number, z1: number) => {
    for (let i = 0; i < SKIRT_SEGMENTS; i++) {
      const t = i / SKIRT_SEGMENTS;
      out.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
  };
  edge(bbox.minX, bbox.minZ, bbox.maxX, bbox.minZ); // south
  edge(bbox.maxX, bbox.minZ, bbox.maxX, bbox.maxZ); // east
  edge(bbox.maxX, bbox.maxZ, bbox.minX, bbox.maxZ); // north
  edge(bbox.minX, bbox.maxZ, bbox.minX, bbox.minZ); // west
  return out;
};

// The vertical wall at the basin's perimeter: for each perimeter sample a
// quad from the floor (its height there) up to the planet surface — the
// visible side of the bowl. Winding (from a CCW-perimeter, above) is outward;
// the material is DoubleSide so the inner face (seen from the floor) renders.
export const buildBasinSkirt = (
  bbox: BasinBBox,
  sampleFloorY: (x: number, z: number) => number,
  radius: number
): { positions: number[]; indices: number[] } => {
  const perimeter = buildPerimeter(bbox);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < perimeter.length; i++) {
    const [x, z] = perimeter[i];
    const floorY = sampleFloorY(x, z);
    const { surfacePoint } = flatFieldToSphereSurface(x, z, radius);
    const bottom = positions.length / 3;
    positions.push(x, floorY, z); // bottom (on the floor)
    positions.push(x, surfacePoint.y, z); // top (at the surface)
    // Wrap the last sample back to the first so the wall closes into a loop
    // (the final edge segment is covered by the wrapping quad).
    const nextBottom = ((i + 1) % perimeter.length) * 2;
    const a = bottom;
    const b = bottom + 1; // top of current
    const c = nextBottom;
    const d = nextBottom + 1; // top of next
    // (a, b, d) + (a, d, c): outward-facing for a CCW perimeter.
    indices.push(a, b, d, a, d, c);
  }
  return { positions, indices };
};

const buildGeometry = (part: {
  positions: number[];
  indices: number[];
}): BufferGeometry => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(part.positions, 3)
  );
  geometry.setIndex(part.indices);
  geometry.computeVertexNormals();
  return geometry;
};

/**
 * The two meshes a carved basin needs: the **bowl** (a fine grid over the
 * basin cap, every vertex on the floor sampler) and the **skirt** (the
 * vertical wall at the perimeter dropping from the floor to the surface). The
 * floor sampler (the basin's flat bottom eased back to the surface over its
 * bank) is passed in, so the same builders serve the deep canyon basin and
 * the shallow water basins — the difference is the depth and bank width the
 * sampler bakes in.
 */
export const buildBasinMeshes = (
  capBBox: BasinBBox,
  poolBBox: BasinBBox,
  sampleFloorY: (x: number, z: number) => number,
  radius: number
): { bowl: BufferGeometry; skirt: BufferGeometry } => {
  return {
    bowl: buildGeometry(buildBasinBowlGrid(capBBox, sampleFloorY)),
    skirt: buildGeometry(buildBasinSkirt(poolBBox, sampleFloorY, radius)),
  };
};
