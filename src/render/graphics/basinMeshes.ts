import { BufferGeometry, Float32BufferAttribute } from "three";

import { flatFieldToSphereSurface } from "../../game/level/planetSurfaceMapping";

// The floor is a smooth curve, so it needs enough vertices to round.
const GRID_SEGMENTS = 40;
// The wall follows the sphere's curvature, so it needs enough points.
const SKIRT_SEGMENTS = 24;

export type BasinBBox = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

// A plain square mesh whose vertices the sampler drops below the surface.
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

// Ordered, closed CCW loop sampled at SKIRT_SEGMENTS per edge.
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

// The vertical wall from the floor up to the surface; the material is
// DoubleSide so the inner face renders.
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
    positions.push(x, floorY, z);
    positions.push(x, surfacePoint.y, z);
    // Wrap the last sample back to the first so the wall closes.
    const nextBottom = ((i + 1) % perimeter.length) * 2;
    const a = bottom;
    const b = bottom + 1;
    const c = nextBottom;
    const d = nextBottom + 1;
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
 * The bowl and skirt meshes; the floor sampler is passed in so the same
 * builders serve both the canyon basin and the water basins.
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
