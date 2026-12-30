import {
  Box3,
  Frustum,
  Matrix4,
  Sphere,
  Vector3,
  type Camera,
  type Object3D,
} from "three";

/**
 * Reusable per-frame frustum culling for a group of objects. three.js already
 * culls each Mesh, but `projectObject` still walks every object in a group;
 * culling the whole group with one O(1) bounding-sphere test (setting
 * `group.visible = false`) skips the subtree. Toggling `visible` remounts
 * nothing and doesn't affect raycasting (three tests `layers`, not `visible`).
 * `margin` (world units) adds hysteresis so fast units don't pop at the edge.
 */

/**
 * Per-object culling state for one `useFrustumCulling` hook; reused every frame
 * (no per-frame GC).
 */
export type FrustumCullingState = {
  /** Previous frame's visibility (hysteresis). */
  wasVisible: boolean;
  /** True once the bounding radius has been measured. */
  measured: boolean;
  /** World-space bounding radius, re-measured when a descendant transform or child set changes. */
  radius: number;
  /** Flat pre-order capture of descendants' local transforms (10 floats each), taken when `radius` was last measured; compared cheaply to detect staleness. */
  transformSnapshot: Float64Array;
  /** Reused bounding-sphere center. */
  center: Vector3;
  /** Reused "hide" frustum (show frustum expanded by the margin). */
  hideFrustum: Frustum;
  /** Version of the shared frustum `hideFrustum` was built from. */
  hideVersion: number;
  /** Margin `hideFrustum` was expanded by (NaN until first build). */
  hideMargin: number;
};

const _testSphere = new Sphere(new Vector3(), 0);

export const createFrustumCullingState = (): FrustumCullingState => ({
  wasVisible: true,
  measured: false,
  radius: 0,
  transformSnapshot: new Float64Array(0),
  center: new Vector3(),
  hideFrustum: new Frustum(),
  hideVersion: -1,
  hideMargin: Number.NaN,
});

/** Builds the camera's exact view frustum into `out`, updating its world matrix first so it's correct even before the renderer's own update. */
export const buildFrustumFromCamera = (
  camera: Camera,
  viewProjection: Matrix4,
  out: Frustum
): Frustum => {
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse
  );
  out.setFromProjectionMatrix(viewProjection);
  return out;
};

/** Expands `frustum` in place by `margin` (world units) — the "hide" threshold for hysteresis. */
export const expandFrustum = (frustum: Frustum, margin: number): Frustum => {
  if (margin <= 0) return frustum;
  const planes = frustum.planes;
  for (const element of planes) {
    element.constant += margin;
  }
  return frustum;
};

/**
 * Hysteresis visibility test: visible if it intersects `showFrustum`; keep the
 * previous state within the `hideFrustum` (grace band); otherwise hidden.
 */
export const isSphereVisible = (
  center: Vector3,
  radius: number,
  showFrustum: Frustum,
  hideFrustum: Frustum,
  wasVisible: boolean
): boolean => {
  _testSphere.center.copy(center);
  _testSphere.radius = radius;
  if (showFrustum.intersectsSphere(_testSphere)) return true;
  if (hideFrustum.intersectsSphere(_testSphere)) return wasVisible;
  return false;
};

/**
 * Conservative world-space bounding radius of `object`'s subtree, from its world
 * origin to the farthest bounding-box corner (a convex max at a vertex). Valid
 * under the root's own rotation — rotating about the origin preserves each
 * point's distance — so it can be cached without tracking the root transform
 * (verified across root quaternions in `frustumCulling.test.ts`). Root scale
 * assumed 1.
 */
export const computeBoundingRadius = (object: Object3D): number => {
  object.updateWorldMatrix(true, true);
  const box = new Box3().setFromObject(object);
  if (box.isEmpty()) return 0;
  const origin = object.getWorldPosition(new Vector3());
  let maxDist = 0;
  const corner = new Vector3();
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z);
        maxDist = Math.max(maxDist, corner.distanceTo(origin));
      }
    }
  }
  return maxDist;
};

const TRANSFORM_FLOATS_PER_NODE = 10;

/**
 * `userData` flag marking a subtree in gentle perpetual motion (a tower's idle
 * top node). Displacement is bounded far inside the hysteresis margin, so the
 * staleness snapshot excludes it; capture and staleness check skip flagged
 * subtrees identically to keep index sequences aligned.
 */
export const FRUSTUM_CULL_SNAPSHOT_EXCLUDE = "frustumCullSnapshotExclude";

const isSnapshotExcluded = (o: Object3D): boolean =>
  o.userData?.[FRUSTUM_CULL_SNAPSHOT_EXCLUDE] === true;

/** Captures descendants' local transforms (never `object` itself) as a flat pre-order sequence of 10 floats per node; skips `FRUSTUM_CULL_SNAPSHOT_EXCLUDE` subtrees. */
export const captureTransformSnapshot = (object: Object3D): Float64Array => {
  const values: number[] = [];
  const walk = (o: Object3D): void => {
    if (isSnapshotExcluded(o)) return;
    const p = o.position,
      q = o.quaternion,
      s = o.scale;
    values.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z);
    for (const c of o.children) walk(c);
  };
  for (const c of object.children) walk(c);
  return new Float64Array(values);
};

/** True when any descendant's transform or the child set changed since `snapshot` (any can grow the bounding sphere). Steady-state enemies return false in a cheap compare. */
export const isTransformSnapshotStale = (
  object: Object3D,
  snapshot: Float64Array
): boolean => {
  let stale = false;
  let i = 0;
  const walk = (o: Object3D): void => {
    if (stale) return;
    if (isSnapshotExcluded(o)) return;
    if (i + TRANSFORM_FLOATS_PER_NODE > snapshot.length) {
      stale = true;
      return;
    }
    const p = o.position,
      q = o.quaternion,
      s = o.scale;
    stale =
      p.x !== snapshot[i] ||
      p.y !== snapshot[i + 1] ||
      p.z !== snapshot[i + 2] ||
      q.x !== snapshot[i + 3] ||
      q.y !== snapshot[i + 4] ||
      q.z !== snapshot[i + 5] ||
      q.w !== snapshot[i + 6] ||
      s.x !== snapshot[i + 7] ||
      s.y !== snapshot[i + 8] ||
      s.z !== snapshot[i + 9];
    if (stale) return;
    i += TRANSFORM_FLOATS_PER_NODE;
    for (const c of o.children) walk(c);
  };
  for (const c of object.children) walk(c);
  // Fewer live nodes than snapshotted (a child was removed).
  return stale || i !== snapshot.length;
};
