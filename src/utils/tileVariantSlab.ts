import { BufferGeometry, Float32BufferAttribute } from "three";

import type { WaterVariant } from "../core/types/game";

type Vec2 = [number, number];

/**
 * Partial-tile water/land slab geometry for the 9-tile water scheme. A
 * partial water tile is drawn as two slabs partitioning the tile: an animated
 * water slab over the water footprint and a land slab over the complement.
 *
 * Footprints are in tile-local `u` (east) / `v` (north), mapped to three.js by
 * `x = u`, `z = -v`. The water slab's top face is subdivided on an 8x8 grid so
 * the vertex-displacement swell has vertices to move; the land slab is a flat
 * fan. The water slab's side walls are split at the same boundary vertices as
 * its top face, so the displaced top edge stays watertight. All faces are
 * non-indexed with flat normals.
 */

type PartialVariant = Exclude<WaterVariant, "full">;

// 8x8 subdivision of the water slab's top face (matches the full-tile box).
const GRID_N = 8;

// Water footprint for each partial variant, CCW in (u, v). Laid out as a 3x3
// showcase, the eight water regions join into one connected octagon.
export const waterFootprint = (variant: PartialVariant, a: number): Vec2[] => {
  switch (variant) {
    case "half-n":
      return [[-a, -a], [a, -a], [a, 0], [-a, 0]];
    case "half-s":
      return [[-a, 0], [a, 0], [a, a], [-a, a]];
    case "half-e":
      return [[-a, -a], [0, -a], [0, a], [-a, a]];
    case "half-w":
      return [[0, -a], [a, -a], [a, a], [0, a]];
    case "corner-nw":
      return [[a, -a], [a, 0], [0, -a]];
    case "corner-ne":
      return [[-a, -a], [0, -a], [-a, 0]];
    case "corner-se":
      return [[-a, a], [-a, 0], [0, a]];
    case "corner-sw":
      return [[a, a], [0, a], [a, 0]];
  }
};

// Land footprint (the complement of the water footprint), CCW.
const landFootprint = (variant: PartialVariant, a: number): Vec2[] => {
  switch (variant) {
    case "half-n":
      return [[-a, 0], [a, 0], [a, a], [-a, a]];
    case "half-s":
      return [[-a, -a], [a, -a], [a, 0], [-a, 0]];
    case "half-e":
      return [[0, -a], [a, -a], [a, a], [0, a]];
    case "half-w":
      return [[-a, -a], [0, -a], [0, a], [-a, a]];
    case "corner-nw":
      return [[-a, -a], [0, -a], [a, 0], [a, a], [-a, a]];
    case "corner-ne":
      return [[-a, a], [-a, 0], [0, -a], [a, -a], [a, a]];
    case "corner-se":
      return [[a, a], [0, a], [-a, 0], [-a, -a], [a, -a]];
    case "corner-sw":
      return [[-a, a], [-a, -a], [a, -a], [a, 0], [0, a]];
  }
};

const cross2 = (ax: number, ay: number, bx: number, by: number): number =>
  ax * by - ay * bx;

const lineIntersect = (p: Vec2, q: Vec2, a: Vec2, b: Vec2): Vec2 => {
  const denom = cross2(q[0] - p[0], q[1] - p[1], b[0] - a[0], b[1] - a[1]);
  const s =
    cross2(a[0] - p[0], a[1] - p[1], b[0] - a[0], b[1] - a[1]) / denom;
  return [p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])];
};

// Sutherland–Hodgman convex clip.
const clipConvex = (subject: Vec2[], clip: Vec2[]): Vec2[] => {
  let output = subject;
  for (let i = 0; i < clip.length; i += 1) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j += 1) {
      const current = input[j];
      const previous = input[(j + input.length - 1) % input.length];
      const currentInside =
        cross2(b[0] - a[0], b[1] - a[1], current[0] - a[0], current[1] - a[1]) >=
        0;
      const previousInside =
        cross2(b[0] - a[0], b[1] - a[1], previous[0] - a[0], previous[1] - a[1]) >=
        0;
      if (currentInside && previousInside) {
        output.push(current);
      } else if (currentInside && !previousInside) {
        output.push(lineIntersect(previous, current, a, b), current);
      } else if (!currentInside && previousInside) {
        output.push(lineIntersect(previous, current, a, b));
      }
    }
  }
  return output;
};

const pushTri = (
  positions: number[],
  p: Vec2,
  q: Vec2,
  r: Vec2,
  y: number
) => {
  positions.push(p[0], y, -p[1]);
  positions.push(q[0], y, -q[1]);
  positions.push(r[0], y, -r[1]);
};

// The point where segment p0->p1 crosses the grid line `axis = value`, or null.
const gridLineCrossing = (
  p0: Vec2,
  p1: Vec2,
  axis: 0 | 1,
  value: number
): Vec2 | null => {
  const a0 = p0[axis];
  const a1 = p1[axis];
  if (a0 === a1) return null;
  const t = (value - a0) / (a1 - a0);
  if (t < -1e-9 || t > 1 + 1e-9) return null;
  const tc = t < 0 ? 0 : t > 1 ? 1 : t;
  return [p0[0] + tc * (p1[0] - p0[0]), p0[1] + tc * (p1[1] - p0[1])];
};

// The points where each footprint edge crosses the 8x8 grid, grouped per edge
// and sorted along it — the side walls split at them to stay watertight.
export const topBoundaryVertices = (
  footprint: Vec2[],
  tileSize: number
): Vec2[][] => {
  const a = tileSize / 2;
  const cell = (2 * a) / GRID_N;
  const edges: Vec2[][] = [];
  for (let i = 0; i < footprint.length; i += 1) {
    const p0 = footprint[i];
    const p1 = footprint[(i + 1) % footprint.length];
    const dirX = p1[0] - p0[0];
    const dirY = p1[1] - p0[1];
    const param = (p: Vec2) => (p[0] - p0[0]) * dirX + (p[1] - p0[1]) * dirY;
    const pts: Vec2[] = [];
    for (let g = 0; g <= GRID_N; g += 1) {
      const line = -a + g * cell;
      const cu = gridLineCrossing(p0, p1, 0, line);
      const cv = gridLineCrossing(p0, p1, 1, line);
      if (cu) pts.push(cu);
      if (cv) pts.push(cv);
    }
    pts.sort((p, q) => param(p) - param(q));
    const deduped: Vec2[] = [];
    for (const p of pts) {
      const last = deduped[deduped.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) deduped.push(p);
    }
    edges.push(deduped);
  }
  return edges;
};

// Build a non-indexed slab for a CCW footprint: grid-clipped top face when
// `subdivided` (water), a flat fan otherwise (land), a fan bottom, vertical
// side walls. Centered on the origin; top at +halfH, bottom at -halfH.
const buildSlabGeometry = (
  footprint: Vec2[],
  tileSize: number,
  halfH: number,
  subdivided: boolean
): BufferGeometry => {
  const a = tileSize / 2;
  const positions: number[] = [];

  if (subdivided) {
    const cell = (2 * a) / GRID_N;
    for (let i = 0; i < GRID_N; i += 1) {
      for (let j = 0; j < GRID_N; j += 1) {
        const u0 = -a + i * cell;
        const v0 = -a + j * cell;
        const u1 = u0 + cell;
        const v1 = v0 + cell;
        const clipped = clipConvex(
          [
            [u0, v0],
            [u1, v0],
            [u1, v1],
            [u0, v1],
          ],
          footprint
        );
        for (let k = 1; k < clipped.length - 1; k += 1) {
          pushTri(positions, clipped[0], clipped[k], clipped[k + 1], halfH);
        }
      }
    }
  } else {
    for (let k = 1; k < footprint.length - 1; k += 1) {
      pushTri(positions, footprint[0], footprint[k], footprint[k + 1], halfH);
    }
  }

  // Bottom face (fan, reversed winding so the normal points down).
  for (let k = 1; k < footprint.length - 1; k += 1) {
    pushTri(positions, footprint[0], footprint[k + 1], footprint[k], -halfH);
  }

  // Side walls: split at the top face's boundary vertices (subdivided water
  // slab only) so the wall's top edge coincides with the displaced boundary.
  const wallSplits = subdivided ? topBoundaryVertices(footprint, tileSize) : null;
  for (let i = 0; i < footprint.length; i += 1) {
    const e0 = footprint[i];
    const e1 = footprint[(i + 1) % footprint.length];
    const along = wallSplits ? wallSplits[i] : [e0, e1];
    for (let s = 0; s < along.length - 1; s += 1) {
      const p0 = along[s];
      const p1 = along[s + 1];
      const ax = p0[0];
      const az = -p0[1];
      const bx = p1[0];
      const bz = -p1[1];
      // Triangle 1: normal outward along the edge.
      positions.push(ax, -halfH, az, bx, -halfH, bz, bx, halfH, bz);
      // Triangle 2.
      positions.push(ax, -halfH, az, bx, halfH, bz, ax, halfH, az);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
};

// One geometry per (variant, size), shared across every tile of a level.
const waterSlabCache = new Map<string, BufferGeometry>();
const landSlabCache = new Map<string, BufferGeometry>();

const getWaterVariantSlab = (
  variant: PartialVariant,
  tileSize: number,
  halfH: number
): BufferGeometry => {
  const key = `water|${variant}|${tileSize}x${halfH}`;
  const entry = waterSlabCache.get(key);
  if (entry) return entry;
  const geometry = buildSlabGeometry(
    waterFootprint(variant, tileSize / 2),
    tileSize,
    halfH,
    true
  );
  waterSlabCache.set(key, geometry);
  return geometry;
};

const getLandVariantSlab = (
  variant: PartialVariant,
  tileSize: number,
  halfH: number
): BufferGeometry => {
  const key = `land|${variant}|${tileSize}x${halfH}`;
  const entry = landSlabCache.get(key);
  if (entry) return entry;
  const geometry = buildSlabGeometry(
    landFootprint(variant, tileSize / 2),
    tileSize,
    halfH,
    false
  );
  landSlabCache.set(key, geometry);
  return geometry;
};

export type WaterVariantSlabs = {
  /** The wet-half slab (subdivided top) for partial variants. */
  water: BufferGeometry | null;
  /** The dry-half slab for partial variants. */
  land: BufferGeometry | null;
};

// Resolve the slabs a water tile needs; `full` yields no partial slabs.
export const getWaterVariantSlabs = (
  variant: WaterVariant,
  tileSize: number,
  halfH: number
): WaterVariantSlabs => {
  if (variant === "full") return { water: null, land: null };
  return {
    water: getWaterVariantSlab(variant, tileSize, halfH),
    land: getLandVariantSlab(variant, tileSize, halfH),
  };
};
