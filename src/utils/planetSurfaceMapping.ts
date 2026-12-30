import { Matrix4, Object3D, Quaternion, Vector3 } from "three";

import { tileToWorldCoordinate } from "./levelEditor";

export const GROUND_SIZE_RADIUS_FACTOR = 20;
export const GROUND_POLE_EPSILON = -0.2;

export const getPlanetRadius = (gridSize: number, tileSize: number): number => {
  const groundSize = gridSize * tileSize;
  return Math.max(groundSize * GROUND_SIZE_RADIUS_FACTOR, groundSize);
};

export const getPlanetSphereCenter = (radius: number): Vector3 => {
  return new Vector3(0, -radius - GROUND_POLE_EPSILON, 0);
};

export const getPlanetSphereMeshPositionY = (radius: number): number => {
  return -radius - GROUND_POLE_EPSILON;
};

export const KEY_LIGHT_POSITION = [10, 16, 6] as const;

// The key light's base position (Light.tsx) is [10, 16, 6] — 16 units above the
// board. The cloud shell's top pole sits at `radius * (factor - 1) + epsilon`
// (the shell sphere is centred at the ground sphere's centre, ~`radius` below
// the board), so on large boards the shell pole rises above the light and the
// light would end up INSIDE the shell. The scale lifts the light's position and
// the shadow camera's reach with the board; the default 20x20 board keeps the
// original position and far plane exactly (scale 1).
//
// It must be computed from the shell's TOP height, not its sphere radius: the
// radius is ~412 on the default board (26x the light's base height), which
// would park the light ~400 units up and inflate the shadow map's NDC bias
// (world units = bias * (far - near) / 2) ~26x — enough to eat every contact
// shadow near the towers' bases.
export const getKeyLightScale = (
  gridSize: number,
  tileSize: number,
  shellRadiusFactor: number
): number => {
  const radius = getPlanetRadius(gridSize, tileSize);
  const shellTopY =
    getPlanetSphereMeshPositionY(radius) + radius * shellRadiusFactor;
  // Margin 3: the default 20x20 board's shell top is ~12.2 (the ground pole
  // epsilon is -0.2, so the shell centre sits at -(R + 0.2)), and 12.2 + 3 =
  // 15.2 < 16 keeps the scale at exactly 1 there — the light's base pose and
  // the shadow camera's far plane stay untouched on the default board.
  const margin = 3;
  return Math.max(1, (shellTopY + margin) / KEY_LIGHT_POSITION[1]);
};

type FlatFieldToSphereResult = {
  surfacePoint: Vector3;
  normal: Vector3;
};

const scratchDirection = new Vector3();
const scratchForward = new Vector3();
const scratchRight = new Vector3();

export const flatFieldToSphereSurface = (
  worldX: number,
  worldZ: number,
  radius: number,
  outSurfacePoint?: Vector3,
  outNormal?: Vector3
): FlatFieldToSphereResult => {
  const center = getPlanetSphereCenter(radius);
  const northPoleY = center.y + radius;
  const qx = worldX;
  const qy = northPoleY;
  const qz = worldZ;

  scratchDirection.set(qx - center.x, qy - center.y, qz - center.z);
  const len = scratchDirection.length();
  if (len < 1e-12) {
    scratchDirection.set(0, 1, 0);
  } else {
    scratchDirection.multiplyScalar(1 / len);
  }

  const normal = outNormal ?? new Vector3();
  normal.copy(scratchDirection);

  const surfacePoint = outSurfacePoint ?? new Vector3();
  surfacePoint.copy(center).addScaledVector(normal, radius);

  return { surfacePoint, normal };
};

export const getSurfaceQuaternion = (
  normal: Vector3,
  out?: Quaternion
): Quaternion => {
  const quat = out ?? new Quaternion();
  return quat.setFromUnitVectors(new Vector3(0, 1, 0), normal);
};

export const flatFieldToSphereTileMeshCenter = (
  worldX: number,
  worldZ: number,
  radius: number,
  halfHeightY: number,
  out?: Vector3
): Vector3 => {
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    worldX,
    worldZ,
    radius
  );
  const result = out ?? new Vector3();
  return result.copy(surfacePoint).addScaledVector(normal, halfHeightY);
};

export const flatCombatPointToWorldPosition = (
  flatX: number,
  flatZ: number,
  offsetAlongNormal: number,
  radius: number,
  out?: Vector3
): Vector3 => {
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    flatX,
    flatZ,
    radius
  );
  const result = out ?? new Vector3();
  return result.copy(surfacePoint).addScaledVector(normal, offsetAlongNormal);
};

// Cancelling the menu planet-spin ancestor: the projectile/beam pools render
// inside the same `PlanetSpin` group, so a combat-space point baked with the
// group's rotation applied would receive it a second time in the view and the
// shot would leave the barrel tip at a stale angle. The spin lives only on the
// `planet-spin` group's rotation; everything below it (footing pose, aim yaw,
// fit scale) belongs to the flat frame, so the local-matrix chain is composed
// from the node up to — but not including — the spin group. The chain is built
// from the nodes' local matrices rather than their `matrixWorld`: the menu
// freezes the planet subtree and copies the spin onto the group's quaternion,
// and the sim writes the aim yaw onto the turret node right before firing, so
// the node's local matrix is recomposed here while the frozen ancestors'
// matrices were re-baked by `freezeSubtree` this frame.
export const flatCombatFrameToWorldPosition = (
  local: Vector3,
  node: Object3D,
  out?: Vector3
): Vector3 => {
  const result = out ?? new Vector3();
  node.updateMatrix();
  result.copy(local);
  let current: Object3D | null = node;
  while (current && current.name !== "planet-spin") {
    result.applyMatrix4(current.matrix);
    current = current.parent;
  }
  return result;
};

// The board's tiles sit tangent to the analytic (true) sphere, but the ground
// is a faceted SphereGeometry whose chord surface sags *below* the true
// sphere. Right at the board's rim that sag reads as a raised-plate step and
// the dark rim line (the tiles "floating" above the planet). The sag at the
// board's farthest point (its corner) scales as ~radius / segments^2, so the
// segment count scales with sqrt(radius) to keep the rim gap sub-pixel
// (~4mm) for every board size — 100 segments (the old fixed value) leaves a
// ~32mm gap on the 20x20 board and a ~100mm gap on the 64x64 stress board.
// Shared by the ground and the vein carrier: a carrier built on the same grid
// stays a constant lift above Ground on every facet instead of dipping below
// it between the ground's denser facets.
const MIN_GROUND_SEGMENTS = 100;
const MAX_GROUND_SEGMENTS = 1024;
const GROUND_RIM_TARGET_GAP = 0.004; // world units to keep at the board rim
// Empirical chord-sag coefficient: rim gap ~= COEFF * radius / segments^2.
const GROUND_SAG_COEFFICIENT = 1.25;
export const getGroundSegments = (radius: number): number => {
  const segments = Math.sqrt(
    (GROUND_SAG_COEFFICIENT * radius) / GROUND_RIM_TARGET_GAP
  );
  return Math.min(
    MAX_GROUND_SEGMENTS,
    Math.max(MIN_GROUND_SEGMENTS, Math.round(segments))
  );
};

export const getGridMaxTileTopWorldY = (
  gridSize: number,
  tileSize: number,
  tileHeightY: number,
  radius: number
): number => {
  let maxY = -Infinity;
  for (let gridX = 0; gridX < gridSize; gridX++) {
    for (let gridZ = 0; gridZ < gridSize; gridZ++) {
      const wx = tileToWorldCoordinate(gridX, gridSize, tileSize);
      const wz = tileToWorldCoordinate(gridZ, gridSize, tileSize);
      const { surfacePoint, normal } = flatFieldToSphereSurface(wx, wz, radius);
      const topY = surfacePoint.y + normal.y * tileHeightY;
      maxY = Math.max(maxY, topY);
    }
  }
  return maxY;
};

export const flatFieldToSphereTilePose = (
  worldX: number,
  worldZ: number,
  radius: number,
  halfHeightY: number
): { position: Vector3; quaternion: Quaternion } => {
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    worldX,
    worldZ,
    radius
  );
  const position = new Vector3()
    .copy(surfacePoint)
    .addScaledVector(normal, halfHeightY);
  const quaternion = getSurfaceQuaternion(normal);
  return { position, quaternion };
};

export const getQuaternionForPathStrip = (
  worldX: number,
  worldZ: number,
  flatDirX: number,
  flatDirZ: number,
  radius: number,
  out?: Quaternion
): Quaternion => {
  const { normal } = flatFieldToSphereSurface(worldX, worldZ, radius);
  const { forward, right } = getFlatTangentBasisOnSphere(
    worldX,
    worldZ,
    flatDirX,
    flatDirZ,
    radius
  );
  const m = new Matrix4();
  m.makeBasis(forward, normal, right);
  return (out ?? new Quaternion()).setFromRotationMatrix(m);
};

/**
 * Orientation for a group whose local +x axis should point along the flat
 * direction `flatDirX`/`flatDirZ` tangent to the planet surface at `normal`,
 * with the local +y axis as that normal. Same basis convention as
 * `getQuaternionForPathStrip`, but built from a precomputed normal and
 * reusing a caller-provided matrix, so it is allocation-free for per-frame
 * use (the Enemy render component orients each enemy this way).
 */
export const getFacingQuaternionOnSphere = (
  flatDirX: number,
  flatDirZ: number,
  normal: Vector3,
  matrix: Matrix4,
  out: Quaternion
): Quaternion => {
  const dx = Math.hypot(flatDirX, flatDirZ) < 1e-12 ? 1 : flatDirX;
  const dz = Math.hypot(flatDirX, flatDirZ) < 1e-12 ? 0 : flatDirZ;

  const forward = scratchForward.set(dx, 0, dz);
  forward.addScaledVector(normal, -normal.dot(forward));
  if (forward.lengthSq() < 1e-12) {
    forward.set(1, 0, 0);
    forward.addScaledVector(normal, -normal.dot(forward));
  }
  forward.normalize();

  const right = scratchRight.crossVectors(forward, normal).normalize();

  matrix.makeBasis(forward, normal, right);
  return out.setFromRotationMatrix(matrix);
};

/**
 * Local quaternion for a child (e.g. the enemy health bar) that should face
 * the camera: childWorldQ must equal cameraWorldQ, and childWorldQ =
 * parentWorldQ * localQ, so localQ = parentWorldQ^-1 * cameraWorldQ.
 * Allocation-free per-frame use via caller-provided `out`.
 */
export const getBillboardLocalQuaternion = (
  parentWorldQuat: Quaternion,
  cameraWorldQuat: Quaternion,
  out: Quaternion
): Quaternion => {
  return out.copy(parentWorldQuat).invert().multiply(cameraWorldQuat);
};

export const flatFieldToSphereOverlayPlanePose = (
  worldX: number,
  worldZ: number,
  radius: number,
  heightAlongNormal: number
): { position: Vector3; quaternion: Quaternion } => {
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    worldX,
    worldZ,
    radius
  );
  const position = surfacePoint
    .clone()
    .addScaledVector(normal, heightAlongNormal);
  const qTile = getSurfaceQuaternion(normal);
  const tileX = new Vector3(1, 0, 0).applyQuaternion(qTile);
  const tileZ = new Vector3(0, 0, 1).applyQuaternion(qTile);
  const basis = new Matrix4();
  basis.makeBasis(tileX, tileZ.clone().negate(), normal);
  const quaternion = new Quaternion().setFromRotationMatrix(basis);
  return { position, quaternion };
};

export const getFlatTangentBasisOnSphere = (
  worldX: number,
  worldZ: number,
  flatDirX: number,
  flatDirZ: number,
  radius: number,
  outForward?: Vector3,
  outRight?: Vector3
): { forward: Vector3; right: Vector3 } => {
  const { normal } = flatFieldToSphereSurface(worldX, worldZ, radius);
  const flatLen = Math.hypot(flatDirX, flatDirZ);
  const dx = flatLen < 1e-12 ? 1 : flatDirX / flatLen;
  const dz = flatLen < 1e-12 ? 0 : flatDirZ / flatLen;

  const forward = outForward ?? new Vector3();
  forward.set(dx, 0, dz);
  forward.addScaledVector(normal, -normal.dot(forward));
  if (forward.lengthSq() < 1e-12) {
    forward.set(1, 0, 0);
    forward.addScaledVector(normal, -normal.dot(forward));
  }
  forward.normalize();

  const right = outRight ?? new Vector3();
  right.crossVectors(forward, normal).normalize();

  return { forward, right };
};
