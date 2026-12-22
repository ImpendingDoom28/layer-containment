import type { CanyonConfig, PathWaypoint } from "../core/types/game";
import { tileToWorldCoordinate, waypointToTile } from "./levelEditor";
import { flatFieldToSphereSurface } from "./planetSurfaceMapping";

/** Bridge deck height above ground; 0 keeps the walkway flush with the path.
 * Visible deck top is `BRIDGE_ELEVATION + pathYOffset` (see `Path.tsx`). */
export const BRIDGE_ELEVATION = 0;

/** Per-tile canyon occupancy bitmask (1 = canyon), indexed
 * `gridZ * gridSize + gridX`; shared by renderer and bridge elevation. */
export type CanyonMask = Uint8Array;

export const buildCanyonMask = (
  canyons: CanyonConfig[],
  gridSize: number
): CanyonMask => {
  const mask = new Uint8Array(gridSize * gridSize);
  for (const canyon of canyons) {
    if (
      canyon.gridX >= 0 &&
      canyon.gridX < gridSize &&
      canyon.gridZ >= 0 &&
      canyon.gridZ < gridSize
    ) {
      mask[canyon.gridZ * gridSize + canyon.gridX] = 1;
    }
  }
  return mask;
};

export type WaterBridgeTile = { gridX: number; gridZ: number };

/** Per-tile occupancy of the two terrain kinds a path can bridge over:
 * canyons and water. */
export const buildBridgeMasks = (
  canyons: CanyonConfig[],
  waters: WaterBridgeTile[],
  gridSize: number
): { canyon: CanyonMask; water: CanyonMask } => {
  const canyon = buildCanyonMask(canyons, gridSize);
  const water = new Uint8Array(gridSize * gridSize);
  for (const w of waters) {
    if (
      w.gridX >= 0 &&
      w.gridX < gridSize &&
      w.gridZ >= 0 &&
      w.gridZ < gridSize
    ) {
      water[w.gridZ * gridSize + w.gridX] = 1;
    }
  }
  return { canyon, water };
};

const hasAny = (mask: CanyonMask): boolean => {
  for (const v of mask) {
    if (v === 1) return true;
  }
  return false;
};

type SampledTilePoint = {
  gridX: number;
  gridZ: number;
  x: number;
  z: number;
};

/** Resample a path into one point per grid tile it crosses (tile centers).
 * Orthogonal paths preserve shape/length; a diagonal segment falls back to its
 * endpoint (never happens in practice). */
const samplePathToTilePoints = (
  path: PathWaypoint[],
  gridSize: number,
  tileSize: number
): SampledTilePoint[] => {
  const points: SampledTilePoint[] = [];
  const addPoint = (gridX: number, gridZ: number) => {
    const last = points[points.length - 1];
    if (last && last.gridX === gridX && last.gridZ === gridZ) return;
    points.push({
      gridX,
      gridZ,
      x: tileToWorldCoordinate(gridX, gridSize, tileSize),
      z: tileToWorldCoordinate(gridZ, gridSize, tileSize),
    });
  };

  for (let i = 0; i < path.length; i++) {
    const tile = waypointToTile(path[i], gridSize, tileSize);
    if (i === 0) {
      addPoint(tile.gridX, tile.gridZ);
      continue;
    }
    const prev = waypointToTile(path[i - 1], gridSize, tileSize);
    const stepX = Math.sign(tile.gridX - prev.gridX);
    const stepZ = Math.sign(tile.gridZ - prev.gridZ);
    if (stepX !== 0 && stepZ !== 0) {
      addPoint(tile.gridX, tile.gridZ);
      continue;
    }
    let cx = prev.gridX;
    let cz = prev.gridZ;
    let guard = 0;
    while ((cx !== tile.gridX || cz !== tile.gridZ) && guard < gridSize * 4) {
      cx += stepX;
      cz += stepZ;
      addPoint(cx, cz);
      guard += 1;
    }
  }

  return points;
};

/** Bakes the bridge deck height into every path that crosses a canyon or
 * water. `pathWaypoints` is the single source of truth for enemy movement,
 * tower aiming, and path rendering, so setting waypoint y here keeps them
 * consistent. Paths never crossing a bridgeable tile are returned unchanged. */
export const buildCanyonBridgePaths = (
  pathWaypoints: PathWaypoint[][],
  canyons: CanyonConfig[],
  waters: WaterBridgeTile[],
  gridSize: number,
  tileSize: number
): PathWaypoint[][] => {
  const { canyon, water } = buildBridgeMasks(canyons, waters, gridSize);
  if (!hasAny(canyon) && !hasAny(water)) return pathWaypoints;

  return pathWaypoints.map((path) => {
    const points = samplePathToTilePoints(path, gridSize, tileSize);
    const isBridge = points.map(
      (p) =>
        canyon[p.gridZ * gridSize + p.gridX] === 1 ||
        water[p.gridZ * gridSize + p.gridX] === 1
    );
    if (!isBridge.some(Boolean)) return path;
    return points.map((p, i) => ({
      x: p.x,
      y: isBridge[i] ? BRIDGE_ELEVATION : 0,
      z: p.z,
    }));
  });
};

/** A bridgeable tile a path crosses, with the axis-aligned direction of the
 * crossing segment. */
export type BridgeTileSpan = {
  gridX: number;
  gridZ: number;
  dirX: number;
  dirZ: number;
};

/** Bridgeable tiles a path crosses in path order, tagged with the direction of
 * the entering segment (first tile uses its outgoing segment). Used for
 * rendering and crossing validation. */
export const pathCanyonTiles = (
  path: PathWaypoint[],
  canyons: CanyonConfig[],
  waters: WaterBridgeTile[],
  gridSize: number,
  tileSize: number
): BridgeTileSpan[] => {
  if (path.length < 2) return [];
  const { canyon, water } = buildBridgeMasks(canyons, waters, gridSize);
  const points = samplePathToTilePoints(path, gridSize, tileSize);
  const out: BridgeTileSpan[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const key = p.gridZ * gridSize + p.gridX;
    if (canyon[key] !== 1 && water[key] !== 1) continue;
    const other = i > 0 ? points[i - 1] : points[i + 1];
    if (!other) continue;
    out.push({
      gridX: p.gridX,
      gridZ: p.gridZ,
      dirX: Math.sign(p.gridX - other.gridX),
      dirZ: Math.sign(p.gridZ - other.gridZ),
    });
  }
  return out;
};

/** True when spans at the same tile run along different axes. Collinear spans
 * share a deck and are fine; directions are axis-aligned by editor/tests. */
export const isBridgeCrossing = (
  a: { dirX: number; dirZ: number },
  b: { dirX: number; dirZ: number }
): boolean => {
  return (a.dirX !== 0) !== (b.dirX !== 0);
};

// Leg encoding: 1 = -x, 2 = +x, 3 = -z, 4 = +z.
const axisOfLeg = (leg: number): number => (leg <= 2 ? 0 : 1);

// Signed legs at tile `i`: the half-axes toward prev and next points. Using the
// same per-tile footprint the bridge renders catches perpendicular paths
// through corner tiles.
const bridgeLegsAtTile = (points: SampledTilePoint[], i: number): number[] => {
  const legs: number[] = [];
  const addLeg = (other: SampledTilePoint) => {
    const dx = Math.sign(other.x - points[i].x);
    const dz = Math.sign(other.z - points[i].z);
    const leg = dx < 0 ? 1 : dx > 0 ? 2 : dz < 0 ? 3 : 4;
    if (!legs.includes(leg)) legs.push(leg);
  };
  const prev = points[i - 1];
  if (prev) addLeg(prev);
  const next = points[i + 1];
  if (next) addLeg(next);
  return legs;
};

// Legs set aside (shared legs are merges, not crossings); crossing = a leg on
// an axis the other doesn't use.
const crossesAt = (a: number[], b: number[]): boolean => {
  const remainA = a.filter((leg) => !b.includes(leg));
  const remainB = b.filter((leg) => !a.includes(leg));
  return remainA.some((legA) =>
    remainB.some((legB) => axisOfLeg(legA) !== axisOfLeg(legB))
  );
};

/** Pairs of paths whose decks would overlap at the same bridgeable tile. A
 * pair is reported at most once, in path-index order. */
export type BridgeCrossing = {
  pathIndexA: number;
  pathIndexB: number;
  tiles: Array<{ gridX: number; gridZ: number }>;
};

export const findBridgeCrossings = (
  pathWaypoints: PathWaypoint[][],
  canyons: CanyonConfig[],
  waters: WaterBridgeTile[],
  gridSize: number,
  tileSize: number
): BridgeCrossing[] => {
  const { canyon, water } = buildBridgeMasks(canyons, waters, gridSize);
  const isBridgeable = (key: number) =>
    canyon[key] === 1 || water[key] === 1;
  // Per path: legs at each bridgeable tile, keyed by tile index.
  const footprints = pathWaypoints.map((path) => {
    const points = samplePathToTilePoints(path, gridSize, tileSize);
    const map = new Map<number, number[]>();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const key = p.gridZ * gridSize + p.gridX;
      if (!isBridgeable(key)) continue;
      map.set(key, bridgeLegsAtTile(points, i));
    }
    return map;
  });

  const crossings: BridgeCrossing[] = [];
  for (let a = 0; a < footprints.length; a++) {
    for (let b = a + 1; b < footprints.length; b++) {
      const shared: Array<{ gridX: number; gridZ: number }> = [];
      for (const [key, legsA] of footprints[a]) {
        const legsB = footprints[b].get(key);
        if (legsB && crossesAt(legsA, legsB)) {
          shared.push({
            gridX: key % gridSize,
            gridZ: Math.floor(key / gridSize),
          });
        }
      }
      if (shared.length > 0) {
        crossings.push({ pathIndexA: a, pathIndexB: b, tiles: shared });
      }
    }
  }
  return crossings;
};

/** A bridgeable tile with travel direction; `isRunStart`/`isRunEnd` mark where
 * the renderer anchors the support pillars. */
export type BridgeTile = {
  gridX: number;
  gridZ: number;
  worldX: number;
  worldZ: number;
  dirX: number;
  dirZ: number;
  isRunStart: boolean;
  isRunEnd: boolean;
};

/** Bridge tiles a path crosses, in path order, tagged with direction and run
 * start/end. */
export const getBridgeTiles = (
  path: PathWaypoint[],
  canyons: CanyonConfig[],
  waters: WaterBridgeTile[],
  gridSize: number,
  tileSize: number
): BridgeTile[] => {
  const { canyon, water } = buildBridgeMasks(canyons, waters, gridSize);
  const points = samplePathToTilePoints(path, gridSize, tileSize);
  const isBridge = points.map(
    (p) =>
      canyon[p.gridZ * gridSize + p.gridX] === 1 ||
      water[p.gridZ * gridSize + p.gridX] === 1
  );
  const out: BridgeTile[] = [];

  for (let i = 0; i < points.length; i++) {
    if (!isBridge[i]) continue;
    const p = points[i];
    // Direction falls back to +x when degenerate.
    let dirX = 1;
    let dirZ = 0;
    const next = points[i + 1] ?? points[i - 1];
    if (next) {
      const dx = next.x - p.x;
      const dz = next.z - p.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-8) {
        dirX = dx / len;
        dirZ = dz / len;
      }
    }
    out.push({
      gridX: p.gridX,
      gridZ: p.gridZ,
      worldX: p.x,
      worldZ: p.z,
      dirX,
      dirZ,
      isRunStart: i === 0 || !isBridge[i - 1],
      isRunEnd: i === points.length - 1 || !isBridge[i + 1],
    });
  }

  return out;
};

/** How far below the planet surface the canyon floor sits; everything in the
 * basin derives from this value. */
export const CANON_BASIN_DEPTH = 3.5;

/** Bank width: the S-curve rise from floor to surface. The bank sits under the
 * neighboring land tiles, sealing the cut in the ground sphere. */
export const CANON_BASIN_RIM_FADE = 1.0;

/** Exact XZ bounding box of the canyon cells (no margin). */
export type CanyonWorldBBox = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

export const getCanyonWorldBBox = (
  canyons: CanyonConfig[],
  gridSize: number,
  tileSize: number
): CanyonWorldBBox | null => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const canyon of canyons) {
    if (
      canyon.gridX < 0 ||
      canyon.gridX >= gridSize ||
      canyon.gridZ < 0 ||
      canyon.gridZ >= gridSize
    ) {
      continue;
    }
    const x = tileToWorldCoordinate(canyon.gridX, gridSize, tileSize);
    const z = tileToWorldCoordinate(canyon.gridZ, gridSize, tileSize);
    minX = Math.min(minX, x - tileSize / 2);
    maxX = Math.max(maxX, x + tileSize / 2);
    minZ = Math.min(minZ, z - tileSize / 2);
    maxZ = Math.max(maxZ, z + tileSize / 2);
  }
  if (minX === Infinity) return null;
  return { minX, maxX, minZ, maxZ };
};

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Basin floor Y at a world XZ: flat at full depth inside the rectangle,
 * S-curve rising to the surface over `CANON_BASIN_RIM_FADE` outside it,
 * exactly the surface beyond the bank. */
export const sampleBasinFloorY = (
  x: number,
  z: number,
  bbox: CanyonWorldBBox,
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
    CANON_BASIN_DEPTH * smoothstep(CANON_BASIN_RIM_FADE, 0, distFromEdge);
  const { surfacePoint } = flatFieldToSphereSurface(x, z, radius);
  return surfacePoint.y - depth;
};

/** Rectangle expanded by the bank width, so the cap's rim matches where the
 * S-curve has eased to the surface. */
export const getBasinCapBBox = (bbox: CanyonWorldBBox): CanyonWorldBBox => ({
  minX: bbox.minX - CANON_BASIN_RIM_FADE,
  maxX: bbox.maxX + CANON_BASIN_RIM_FADE,
  minZ: bbox.minZ - CANON_BASIN_RIM_FADE,
  maxZ: bbox.maxZ + CANON_BASIN_RIM_FADE,
});
