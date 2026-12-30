import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  SphereGeometry,
} from "three";

import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../app/stores/useGameStore";
import {
  getGroundSegments,
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../game/level/planetSurfaceMapping";
import {
  getBasinCapBBox,
  getCanyonWorldBBox,
} from "../../../game/level/canyonBridges";
import {
  getWaterBasinCapBBox,
  getWaterPoolBBoxes,
} from "../../../game/level/waterBasin";
import { freezeSubtree } from "../../graphics/freezeSubtree";
import { createPlanetGroundMaterial } from "../../graphics/planetGroundMaterial";
import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";
import type { CanyonConfig, WaterBodyConfig } from "../../../game/types/game";

/** The sphere is cut where a basin is needed: triangles overlapping a basin
 * cap's XZ rectangle are clipped, keeping only the outside. All caps are cut
 * in ONE pass (sequential clone-and-rewalk per cap cost ~90s on the 500-pool
 * stress level); a uniform xz grid lookup keeps it O(triangles + caps). */
type CutPoint = { x: number; y: number; z: number };

type HalfPlane = { axis: "x" | "z"; keepMin: boolean; value: number };

type BasinCap = { minX: number; maxX: number; minZ: number; maxZ: number };

// Sutherland–Hodgman clip against one axis-aligned half-plane.
const clipHalfPlane = (poly: CutPoint[], plane: HalfPlane): CutPoint[] => {
  if (poly.length === 0) return [];
  const inside = (pt: CutPoint) =>
    plane.keepMin
      ? pt[plane.axis] <= plane.value
      : pt[plane.axis] >= plane.value;
  // The exact crossing point of the prev→cur segment.
  const cross = (prev: CutPoint, cur: CutPoint): CutPoint => {
    const a = prev[plane.axis] - plane.value;
    const b = cur[plane.axis] - plane.value;
    const t = a / (a - b);
    return {
      x: prev.x + t * (cur.x - prev.x),
      y: prev.y + t * (cur.y - prev.y),
      z: prev.z + t * (cur.z - prev.z),
    };
  };
  const out: CutPoint[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = inside(cur);
    const prevIn = inside(prev);
    if (curIn) {
      if (!prevIn) out.push(cross(prev, cur));
      out.push(cur);
    } else if (prevIn) {
      out.push(cross(prev, cur));
    }
  }
  return out;
};

const clipRegion = (poly: CutPoint[], planes: HalfPlane[]): CutPoint[] =>
  planes.reduce((acc, plane) => clipHalfPlane(acc, plane), poly);

// Twice the signed xz-area; ~0 for degenerate clip results.
const polygonArea2 = (poly: CutPoint[]): number => {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area;
};

// The outside of the cap rectangle, partitioned into four disjoint convex
// half-plane regions.
const outsideRegionPlanes = (
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): HalfPlane[][] => [
  [{ axis: "x", keepMin: true, value: minX }],
  [{ axis: "x", keepMin: false, value: maxX }],
  [
    { axis: "z", keepMin: true, value: minZ },
    { axis: "x", keepMin: false, value: minX },
    { axis: "x", keepMin: true, value: maxX },
  ],
  [
    { axis: "z", keepMin: false, value: maxZ },
    { axis: "x", keepMin: false, value: minX },
    { axis: "x", keepMin: true, value: maxX },
  ],
];

// Uniform xz grid over the caps' union: a triangle only tests caps in the
// cells its own bbox covers.
type CapGrid = {
  cells: number[][];
  minGX: number;
  minGZ: number;
  cellW: number;
  cellH: number;
  count: number;
};

const buildCapGrid = (caps: BasinCap[], boardSize: number): CapGrid => {
  const count = Math.min(
    Math.max(1, Math.ceil(Math.sqrt(caps.length))),
    Math.max(1, Math.ceil(boardSize / 4))
  );
  let minGX = Infinity;
  let maxGX = -Infinity;
  let minGZ = Infinity;
  let maxGZ = -Infinity;
  for (const cap of caps) {
    minGX = Math.min(minGX, cap.minX);
    maxGX = Math.max(maxGX, cap.maxX);
    minGZ = Math.min(minGZ, cap.minZ);
    maxGZ = Math.max(maxGZ, cap.maxZ);
  }
  const cellW = (maxGX - minGX) / count;
  const cellH = (maxGZ - minGZ) / count;
  const cells = Array.from({ length: count * count }, () => [] as number[]);
  for (let i = 0; i < caps.length; i++) {
    const cap = caps[i];
    const c0x = Math.max(0, Math.floor((cap.minX - minGX) / cellW));
    const c1x = Math.min(count - 1, Math.ceil((cap.maxX - minGX) / cellW));
    const c0z = Math.max(0, Math.floor((cap.minZ - minGZ) / cellH));
    const c1z = Math.min(count - 1, Math.ceil((cap.maxZ - minGZ) / cellH));
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        cells[cz * count + cx].push(i);
      }
    }
  }
  return { cells, minGX, minGZ, cellW, cellH, count };
};

// Clips one triangle against every overlapping cap: keep the portion outside
// each cap's rectangle. `sourceVerts` is parallel to `vertices`; a clip point
// coinciding with a corner reuses that source vertex — no duplicates.
const clipAgainstCaps = (
  vertices: Array<{ x: number; y: number; z: number }>,
  sourceVerts: number[],
  caps: BasinCap[],
  capIds: number[],
  index: number[],
  nextVertex: (pt: CutPoint) => number
): void => {
  let pieces: CutPoint[][] = [vertices];
  for (const id of capIds) {
    const cap = caps[id];
    const regions = outsideRegionPlanes(
      cap.minX,
      cap.maxX,
      cap.minZ,
      cap.maxZ
    );
    const next: CutPoint[][] = [];
    for (const piece of pieces) {
      for (const region of regions) {
        const poly = clipRegion(piece, region);
        if (poly.length < 3 || Math.abs(polygonArea2(poly)) < 1e-9) continue;
        next.push(poly);
      }
    }
    pieces = next;
    if (pieces.length === 0) return;
  }

  for (const poly of pieces) {
    const used = new Set<number>();
    const vertexFor = (pt: CutPoint): number => {
      for (let k = 0; k < vertices.length; k++) {
        if (used.has(sourceVerts[k])) continue;
        const same =
          Math.abs(pt.x - vertices[k].x) < 1e-6 &&
          Math.abs(pt.y - vertices[k].y) < 1e-6 &&
          Math.abs(pt.z - vertices[k].z) < 1e-6;
        if (same) {
          used.add(sourceVerts[k]);
          return sourceVerts[k];
        }
      }
      return nextVertex(pt);
    };

    // Fan-triangulate the convex polygon from its first vertex.
    const ids = poly.map(vertexFor);
    for (let i = 1; i < ids.length - 1; i++) {
      const a = ids[0];
      const b = ids[i];
      const c = ids[i + 1];
      if (a === b || b === c || a === c) continue;
      index.push(a, b, c);
    }
  }
};

export const cutSphereAtCanyon = (
  source: BufferGeometry,
  caps: BasinCap[],
  boardSize: number
): BufferGeometry => {
  if (caps.length === 0) return source;
  const geometry = source.clone();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const sourceIndex = source.getIndex()!;
  const index: number[] = [];

  const vertexCount = position.count;
  const cutPositions: number[] = [];
  const cutNormals: number[] = [];
  const nextVertex = (pt: CutPoint): number => {
    const v = vertexCount + cutPositions.length / 3;
    cutPositions.push(pt.x, pt.y, pt.z);
    const len = Math.hypot(pt.x, pt.y, pt.z);
    cutNormals.push(pt.x / len, pt.y / len, pt.z / len);
    return v;
  };

  const vertex = (i: number) => ({
    x: position.getX(i),
    y: position.getY(i),
    z: position.getZ(i),
  });
  const grid = buildCapGrid(caps, boardSize);

  // Every triangle is considered in order (preserves winding). Only triangles
  // near the caps are clipped; this removes ground over edge canyons that lie
  // beyond the pole fan's first ring.
  const srcIndex = sourceIndex.array;
  for (let i = 0; i + 2 < srcIndex.length; i += 3) {
    const v0 = srcIndex[i];
    const v1 = srcIndex[i + 1];
    const v2 = srcIndex[i + 2];
    const p = vertex(v0);
    const q0 = vertex(v1);
    const q1 = vertex(v2);

    // Bounding-box quick reject.
    const minXTri = Math.min(p.x, q0.x, q1.x);
    const maxXTri = Math.max(p.x, q0.x, q1.x);
    const minZTri = Math.min(p.z, q0.z, q1.z);
    const maxZTri = Math.max(p.z, q0.z, q1.z);
    const capIds: number[] = [];
    const g0x = Math.max(0, Math.floor((minXTri - grid.minGX) / grid.cellW));
    const g1x = Math.min(
      grid.count - 1,
      Math.ceil((maxXTri - grid.minGX) / grid.cellW)
    );
    const g0z = Math.max(0, Math.floor((minZTri - grid.minGZ) / grid.cellH));
    const g1z = Math.min(
      grid.count - 1,
      Math.ceil((maxZTri - grid.minGZ) / grid.cellH)
    );
    if (g0x <= g1x && g0z <= g1z) {
      for (let cz = g0z; cz <= g1z; cz++) {
        for (let cx = g0x; cx <= g1x; cx++) {
          for (const id of grid.cells[cz * grid.count + cx]) {
            if (capIds.includes(id)) continue;
            const cap = caps[id];
            if (
              minXTri <= cap.maxX &&
              maxXTri >= cap.minX &&
              minZTri <= cap.maxZ &&
              maxZTri >= cap.minZ
            ) {
              capIds.push(id);
            }
          }
        }
      }
    }
    // Caps' xz footprints also cover the south pole, so require y > 0 —
    // otherwise the clip would carve a matching hole through the far side.
    const minY = Math.min(p.y, q0.y, q1.y);
    if (capIds.length === 0 || minY <= 0) {
      index.push(v0, v1, v2);
      continue;
    }

    clipAgainstCaps([p, q0, q1], [v0, v1, v2], caps, capIds, index, nextVertex);
  }

  geometry.setIndex(index);
  // Drop bounds so the renderer recomputes them from the cut positions.
  geometry.boundingSphere = null;
  geometry.boundingBox = null;
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      new Float32Array([
        ...(position.array as Float32Array),
        ...cutPositions,
      ]),
      3
    )
  );
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute(
      new Float32Array([...(normal.array as Float32Array), ...cutNormals]),
      3
    )
  );
  return geometry;
};

export type GroundProps = {
  /** Board size; defaults to the published level. */
  gridSize?: number;
  /** Canyon cells that cut the basin hole; defaults to the published level. */
  canyons?: CanyonConfig[];
  /** Water bodies that cut pool basins; opt-in, no store fallback — the editor
   * mounts no `WaterBasin`, so falling back would carve holes with no floor. */
  waters?: WaterBodyConfig[];
};

// Stable no-op default: an inline `[]` would change identity each render.
const NO_WATERS: WaterBodyConfig[] = [];

export const Ground: FC<GroundProps> = memo(
  ({
    gridSize: gridSizeProp,
    canyons: canyonsProp,
    waters: watersProp,
  }: GroundProps) => {
    // Props win for the editor, which passes its draft level.
    const { gridSize: storeGridSize, canyons: storeCanyons } =
      useLevelStatics();
    const tileSize = useGameStore(tileSizeSelector);
    const gridSize = gridSizeProp ?? storeGridSize;
    const canyons = canyonsProp ?? storeCanyons;
    // No store fallback: the editor mounts no `WaterBasin`, so falling back
    // would carve holes with no basin floor.
    const waters = watersProp ?? NO_WATERS;

  const radius = getPlanetRadius(gridSize, tileSize);

  const canyonBBox = useMemo(
    () =>
      canyons.length === 0
        ? null
        : getCanyonWorldBBox(canyons, gridSize, tileSize),
    [canyons, gridSize, tileSize]
  );

  // One cap per water pool, grown by the basin bank so rims share one edge.
  const waterCaps = useMemo(
    () =>
      getWaterPoolBBoxes(waters, gridSize, tileSize).map(getWaterBasinCapBBox),
    [waters, gridSize, tileSize]
  );

  const baseGeometry = useMemo(() => {
    const segments = getGroundSegments(radius);
    return new SphereGeometry(radius, segments, segments);
  }, [radius]);

  const geometry = useMemo(() => {
    const caps = [
      ...(canyonBBox ? [getBasinCapBBox(canyonBBox)] : []),
      ...waterCaps,
    ];
    return cutSphereAtCanyon(baseGeometry, caps, gridSize * tileSize);
  }, [baseGeometry, canyonBBox, waterCaps, gridSize, tileSize]);

  // Sphere and board are one continuous surface in one color.
  const material = useMemo(
    () =>
      createPlanetGroundMaterial({
        baseColor: getCssColorValue("scene-gray-700"),
        metalness: 0.05,
        roughness: 0.88,
        regolithHighlight: getCssColorValue("scene-regolith-highlight"),
        regolithShadow: getCssColorValue("scene-regolith-shadow"),
        // The planet radius feeds the analytical cloud-shadow projection's
        // per-board scalars (the shell writes the drift and the on/off gate
        // into the same shared uniform objects every frame — see `cloudShadow`).
        planetRadius: radius,
      }),
    [radius]
  );

  // Dispose only on unmount.
  useEffect(() => {
    return () => material.dispose();
  }, [material]);

  const meshRef = useRef<Mesh>(null);
  useLayoutEffect(() => {
    if (meshRef.current) freezeSubtree(meshRef.current);
  }, [geometry]);

  useEffect(() => {
    return () => baseGeometry.dispose();
  }, [baseGeometry]);

  useEffect(() => {
    if (geometry === baseGeometry) return;
    return () => geometry.dispose();
  }, [geometry, baseGeometry]);

  return (
    <mesh
      ref={meshRef}
      name="ground"
      geometry={geometry}
      material={material}
      position={[0, getPlanetSphereMeshPositionY(radius), 0]}
      receiveShadow
    />
  );
  }
);

Ground.displayName = "Ground";
