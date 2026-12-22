import { useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  Frustum,
  Matrix4,
  Quaternion,
  Vector3,
  type Camera,
  type Group,
} from "three";

import {
  buildFrustumFromCamera,
  captureTransformSnapshot,
  computeBoundingRadius,
  createFrustumCullingState,
  expandFrustum,
  isSphereVisible,
  isTransformSnapshotStale,
} from "../../utils/frustumCulling";

// Hysteresis margin in world units (~ten frames of grace at 60 fps, absorbing
// the one-frame lag between the camera moving and the culling pass reading it).
export const FRUSTUM_CULLING_MARGIN = 2;

type SharedFrustum = {
  /** Exact camera view frustum, rebuilt when the camera changes. */
  show: Frustum;
  /** Camera state the `show` frustum was last built from. */
  lastPosition: Vector3;
  lastQuaternion: Quaternion;
  lastProjection: Matrix4;
  /** True until the first build, so a camera at the default transform still
   * builds a frustum on the first frame. */
  dirty: boolean;
  /** Incremented on every rebuild of `show`, so per-hook hide frustums can
   * detect a fresh view. */
  version: number;
};

const createSharedFrustum = (): SharedFrustum => ({
  show: new Frustum(),
  lastPosition: new Vector3(),
  lastQuaternion: new Quaternion(),
  lastProjection: new Matrix4(),
  dirty: true,
  version: 0,
});

// One exact camera view frustum per frame, shared by every culled object. It
// is rebuilt only when the camera's transform changes.
const sharedFrustums = new Map<Camera, SharedFrustum>();

const getSharedFrustum = (camera: Camera): SharedFrustum => {
  let shared = sharedFrustums.get(camera);
  if (!shared) {
    shared = createSharedFrustum();
    sharedFrustums.set(camera, shared);
  }
  return shared;
};

const cameraChanged = (camera: Camera, shared: SharedFrustum): boolean =>
  shared.dirty ||
  !camera.position.equals(shared.lastPosition) ||
  !camera.quaternion.equals(shared.lastQuaternion) ||
  !camera.projectionMatrix.equals(shared.lastProjection);

/**
 * Culls an object group against the camera frustum every frame: when the
 * group's bounding sphere leaves the view (plus a hysteresis margin) the group
 * is hidden. The bounding radius is re-measured whenever a descendant
 * transform or the child set changes.
 */
export const useFrustumCulling = (
  ref: RefObject<Group | null>,
  margin = FRUSTUM_CULLING_MARGIN
): void => {
  const camera = useThree((state) => state.camera);
  const state = useMemo(() => createFrustumCullingState(), []);
  const viewProjection = useRef(new Matrix4());

  useFrame(() => {
    const object = ref.current;
    if (!object) return;

    const shared = getSharedFrustum(camera);
    // The first hook in a frame rebuilds the shared frustum when the camera moved.
    if (cameraChanged(camera, shared)) {
      buildFrustumFromCamera(camera, viewProjection.current, shared.show);
      shared.lastPosition.copy(camera.position);
      shared.lastQuaternion.copy(camera.quaternion);
      shared.lastProjection.copy(camera.projectionMatrix);
      shared.dirty = false;
      shared.version += 1;
    }

    // Every hook must rebuild its own margin-expanded hide frustum when the
    // shared view was rebuilt.
    if (state.hideVersion !== shared.version || state.hideMargin !== margin) {
      state.hideFrustum.copy(shared.show);
      expandFrustum(state.hideFrustum, margin);
      state.hideVersion = shared.version;
      state.hideMargin = margin;
    }

    // Re-measure the bounding radius when any descendant transform or the
    // child set changes.
    if (
      !state.measured ||
      isTransformSnapshotStale(object, state.transformSnapshot)
    ) {
      state.measured = true;
      state.radius = computeBoundingRadius(object);
      state.transformSnapshot = captureTransformSnapshot(object);
    }

    object.getWorldPosition(state.center);
    state.wasVisible = isSphereVisible(
      state.center,
      state.radius,
      shared.show,
      state.hideFrustum,
      state.wasVisible
    );
    if (object.visible !== state.wasVisible) {
      object.visible = state.wasVisible;
    }
  });
};
