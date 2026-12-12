import { FC, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";

import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  SphereGeometry,
} from "three";

import {
  canyonsSelector,
  gridSizeSelector,
  useLevelStore,
} from "../../../core/stores/useLevelStore";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";
import {
  getBasinCapBBox,
  getCanyonWorldBBox,
} from "../../../utils/canyonBridges";
import {
  getWaterBasinCapBBox,
  getWaterPoolBBoxes,
} from "../../../utils/waterBasin";
import { freezeSubtree } from "../../../utils/freezeSubtree";
import { createPlanetGroundMaterial } from "../../../utils/planetGroundMaterial";
import { getCssColorValue } from "../../ui/lib/cssUtils";
import type { CanyonConfig, WaterBodyConfig } from "../../../core/types/game";

// The board's tiles sit tangent to the analytic (true) sphere, but the ground
// is a faceted SphereGeometry whose chord surface sags *below* the true
// sphere. Right at the board's rim that sag reads as a raised-plate step and
// the dark rim line (the tiles "floating" above the planet). The sag at the
// board's farthest point (its corner) scales as ~radius / segments^2, so the
// segment count scales with sqrt(radius) to keep the rim gap sub-pixel
// (~4mm) for every board size — 100 segments (the old fixed value) leaves a
// ~32mm gap on the 20x20 board and a ~100mm gap on the 64x64 stress board.
const MIN_GROUND_SEGMENTS = 100;
const MAX_GROUND_SEGMENTS = 1024;
const GROUND_RIM_TARGET_GAP = 0.004; // world units to keep at the board rim
// Empirical chord-sag coefficient: rim gap ~= COEFF * radius / segments^2.
const GROUND_SAG_COEFFICIENT = 1.25;
const getGroundSegments = (radius: number): number => {
  const segments = Math.sqrt(
    (GROUND_SAG_COEFFICIENT * radius) / GROUND_RIM_TARGET_GAP
  );
  return Math.min(
    MAX_GROUND_SEGMENTS,
    Math.max(MIN_GROUND_SEGMENTS, Math.round(segments))
  );
};

/**
 * The sphere is cut where a basin needs to be: every triangle whose bounding
 * box overlaps a basin cap's XZ rectangle is clipped against that rectangle,
 * keeping only the portion OUTSIDE the cap — the ground over the basin is cut
 * away and the carved bowl (see `CanyonBasin`) fills the hole. Clipping only
 * the pole-cap fan (the first ring) is not enough, because an edge canyon
 * extends beyond that ring: a later triangle over the basin would otherwise be
 * left in place and hide the basin floor. The clip rectangle is the basin
 * cap's span (`getBasinCapBBox`), so the hole's rim and the cap's rim share
 * one edge: the cap's rim band (under the neighboring land tiles) covers the
 * faceted cut edge — the cone sagging slightly below the analytic sphere — so
 * the seam shows no gap and no sliver.
 *
 * All caps are cut in ONE pass over the index buffer (one clone, one walk):
 * a sequential clone-and-rewalk per cap costs O(caps × triangles) — ~90 s on
 * the 500-pool stress level at high resolution — while the single pass is one
 * walk. Caps are looked up through a uniform xz grid, so a triangle only
 * tests the caps in the cells its own bbox covers (usually zero or one).
 */
type CutPoint = { x: number; y: number; z: number };

type HalfPlane = { axis: "x" | "z"; keepMin: boolean; value: number };

type BasinCap = { minX: number; maxX: number; minZ: number; maxZ: number };

// Sutherland–Hodgman clip of a convex polygon against one axis-aligned
// half-plane. `keepMin` keeps the `axis <= value` side, otherwise the
// `axis >= value` side. Output preserves the input's winding.
const clipHalfPlane = (poly: CutPoint[], plane: HalfPlane): CutPoint[] => {
  if (poly.length === 0) return [];
  const inside = (pt: CutPoint) =>
    plane.keepMin
      ? pt[plane.axis] <= plane.value
      : pt[plane.axis] >= plane.value;
  // The exact point where the prev→cur segment crosses the half-plane.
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

// Twice the signed xz-area of a polygon; ~0 for degenerate (coincident)
// results of a clip where a corner lands exactly on the cap boundary.
const polygonArea2 = (poly: CutPoint[]): number => {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area;
};

// The outside of the cap rectangle, partitioned into four disjoint, convex
// half-plane regions (each is the intersection of a few half-planes). Their
// union is exactly `outside the cap` — the ground we keep — while the cap
// interior (the basin hole) is dropped.
const outsideRegionPlanes = (
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): HalfPlane[][] => [
  [{ axis: "x", keepMin: true, value: minX }], // left of the cap
  [{ axis: "x", keepMin: false, value: maxX }], // right of the cap
  [
    { axis: "z", keepMin: true, value: minZ }, // bottom band
    { axis: "x", keepMin: false, value: minX },
    { axis: "x", keepMin: true, value: maxX },
  ],
  [
    { axis: "z", keepMin: false, value: maxZ }, // top band
    { axis: "x", keepMin: false, value: minX },
    { axis: "x", keepMin: true, value: maxX },
  ],
];

// Uniform xz grid over the caps' union: a triangle only tests the caps in
// the cells its own bbox covers (usually zero or one), keeping the cut a
// single O(triangles + caps) walk instead of one full re-walk per cap. The
// cell count is bounded by the cap count (and by the board, since every cap
// fits on it), so the grid stays small no matter how many pools there are.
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

// Clip one triangle against every overlapping cap: keep the portion OUTSIDE
// each cap's rectangle (the ground), drop the interior (the basin hole). A
// cap's outside regions are disjoint convex half-plane sets, so clipping one
// piece against a cap yields at most four convex pieces; the caps are applied
// in turn, so overlapping caps intersect — exactly what sequential
// clone-and-rewalk passes produced. A triangle wholly inside a cap
// contributes nothing. `sourceVerts` is parallel to `vertices` (its k-th
// entry is the source index of `vertices[k]`); a clip point that coincides
// with one of the triangle's own corners reuses that source vertex — no
// coincident duplicates.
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

    // Fan-triangulate the clipped polygon (convex) from its first vertex.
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

  // Every source triangle is considered in order (so the index buffer keeps
  // the sphere's winding and ordering). A triangle whose bounding box does not
  // overlap any cap's XZ rectangle — which includes everything on the far side
  // of the sphere — is kept untouched; only triangles near the caps (the
  // board) are clipped. This is what removes ground over an edge canyon that
  // lies partly beyond the pole fan's first ring, where clipping only the fan
  // would leave an overhang.
  const srcIndex = sourceIndex.array;
  for (let i = 0; i + 2 < srcIndex.length; i += 3) {
    const v0 = srcIndex[i];
    const v1 = srcIndex[i + 1];
    const v2 = srcIndex[i + 2];
    const p = vertex(v0);
    const q0 = vertex(v1);
    const q1 = vertex(v2);

    // Bounding-box quick reject: no overlap with any cap's XZ rectangle
    // means the triangle is clear of every basin and needs no clipping.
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
    // Only the board (a small cap around the north pole) is ever cut. The
    // basin caps' xz footprints also cover the opposite (south) pole, so
    // require the triangle to be on the north-pole side (y > 0) — otherwise
    // the clip would carve a matching hole through the far side of the planet.
    const minY = Math.min(p.y, q0.y, q1.y);
    if (capIds.length === 0 || minY <= 0) {
      index.push(v0, v1, v2);
      continue;
    }

    clipAgainstCaps([p, q0, q1], [v0, v1, v2], caps, capIds, index, nextVertex);
  }

  geometry.setIndex(index);
  // The clone's bounds describe the uncut sphere; drop them so the renderer
  // recomputes them from the cut positions (frustum culling, raycasts).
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
  /** The board size; defaults to the published level. The editor passes its
      draft grid so the sphere matches the level being built. */
  gridSize?: number;
  /** The canyon cells that cut the basin hole in the sphere; defaults to the
      published level. */
  canyons?: CanyonConfig[];
  /** The water bodies that cut the pool basins in the sphere (one cap per
      pool); opt-in, no store fallback: the game and testing scenes pass them so
      the pools read as recesses the water fills; the editor keeps its
      water as raised slabs and omits the prop. */
  waters?: WaterBodyConfig[];
};

// Stable no-op default for the `waters`-omitted path (an inline `[]` would
// change identity each render and recompute the cut geometry).
const NO_WATERS: WaterBodyConfig[] = [];

export const Ground: FC<GroundProps> = memo(
  ({
    gridSize: gridSizeProp,
    canyons: canyonsProp,
    waters: watersProp,
  }: GroundProps) => {
    const storeGridSize = useLevelStore(gridSizeSelector);
    const storeCanyons = useLevelStore(canyonsSelector);
    const tileSize = useGameStore(tileSizeSelector);
    const gridSize = gridSizeProp ?? storeGridSize;
    const canyons = canyonsProp ?? storeCanyons;
    // Opt-in (no store fallback): the editor omits the prop but has draft water
    // in the store, and it mounts no `WaterBasin` — falling back to the store
    // here would carve holes in the editor with no basin floor. Same for the
    // main menu. A stable constant, so the omitted path's identity never
    // changes and the geometry memo doesn't recompute every render.
    const waters = watersProp ?? NO_WATERS;

  const radius = getPlanetRadius(gridSize, tileSize);

  const canyonBBox = useMemo(
    () =>
      canyons.length === 0
        ? null
        : getCanyonWorldBBox(canyons, gridSize, tileSize),
    [canyons, gridSize, tileSize]
  );

  // One cap per water pool (a contiguous group of water tiles), grown by the
  // basin bank so the cut's rim and the floor's bank share one edge.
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

  // The exposed ring around the board wears the identical procedural
  // regolith as the tile tops (world-space XZ, one shared field, the same
  // tonal treatment and PBR values), so the sphere and the board are one
  // continuous surface in one color. One material per scene.
  const material = useMemo(
    () =>
      createPlanetGroundMaterial({
        baseColor: getCssColorValue("scene-gray-700"),
        metalness: 0.05,
        roughness: 0.88,
        regolithHighlight: getCssColorValue("scene-regolith-highlight"),
        regolithShadow: getCssColorValue("scene-regolith-shadow"),
      }),
    []
  );

  // Stable for the component's lifetime: dispose only on unmount.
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
