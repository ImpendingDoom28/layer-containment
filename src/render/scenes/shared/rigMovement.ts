import { type Camera, MathUtils, Vector3 } from "three";

import {
  CAMERA_EDGE_PAN_HORIZONTAL_SPEED,
  CAMERA_EDGE_PAN_ZONE_PX,
  CAMERA_FIXED_PITCH_RAD,
  CAMERA_FIXED_YAW_RAD,
  CAMERA_PAN_EDGE_MARGIN,
  CAMERA_ZOOM_MAX_HEIGHT,
  CAMERA_ZOOM_MIN_HEIGHT,
  CAMERA_ZOOM_Z_RATIO,
} from "../../constants/cameraControls";
import type { CameraMove } from "../../../app/keybindingsConstants";
import { isPointerOverGameCameraBlock } from "../../../app/isPointerOverGameCameraBlock";

// Reusable vectors to avoid GC pressure in useFrame.
const moveVector = new Vector3();
const edgePanVector = new Vector3();
// Screen-space pan axes in world space: `panRight` = screen right, `panUp` =
// look direction projected onto the ground (screen up).
const panRight = new Vector3();
const panUp = new Vector3();

export const clampZoom = (height: number, maxHeight = CAMERA_ZOOM_MAX_HEIGHT) =>
  MathUtils.clamp(height, CAMERA_ZOOM_MIN_HEIGHT, maxHeight);
export const constrainPan = (target: Vector3, offset: number, size: number) => {
  const min = offset - CAMERA_PAN_EDGE_MARGIN;
  const max = offset + size + CAMERA_PAN_EDGE_MARGIN;
  target.x = MathUtils.clamp(target.x, min, max);
  target.z = MathUtils.clamp(target.z, min, max);
};
export const moveRig = (
  target: Vector3,
  moves: Record<CameraMove, boolean>,
  pointer: { x: number; y: number },
  pointerActive: boolean,
  viewportWidth: number,
  viewportHeight: number,
  travel: number
) => {
  // Pan input is screen-space, rotated into world XZ by the fixed yaw. Edge
  // panning ramps 0→full speed toward the screen border.
  const { forward, backward, left, right } = moves;

  const yawRad = CAMERA_FIXED_YAW_RAD;
  const sinYaw = Math.sin(yawRad);
  const cosYaw = Math.cos(yawRad);
  // YXZ rig ground-projected screen axes: right = (cosYaw, 0, -sinYaw);
  // up = look direction projected onto the ground = (-sinYaw, 0, -cosYaw).
  panRight.set(cosYaw, 0, -sinYaw);
  panUp.set(-sinYaw, 0, -cosYaw);

  // Screen-space input: +x is right, +z is down (screen-up is -z).
  let screenRight = 0;
  let screenUp = 0;
  if (right) {
    screenRight += 1;
  }
  if (left) {
    screenRight -= 1;
  }
  if (forward) {
    screenUp += 1;
  }
  if (backward) {
    screenUp -= 1;
  }

  moveVector.set(0, 0, 0);
  moveVector.addScaledVector(panRight, screenRight);
  moveVector.addScaledVector(panUp, screenUp);

  const { x: pointerX, y: pointerY } = pointer;

  // The cached `pointerActiveRef` can be stale when an overlay mounts under a
  // still pointer; recheck the live block state only inside the border zones
  // so the per-frame `elementFromPoint` cost is paid only while panning.
  const inEdgeZone =
    pointerX < CAMERA_EDGE_PAN_ZONE_PX ||
    pointerX > viewportWidth - CAMERA_EDGE_PAN_ZONE_PX ||
    pointerY < CAMERA_EDGE_PAN_ZONE_PX ||
    pointerY > viewportHeight - CAMERA_EDGE_PAN_ZONE_PX;
  const pointerOverField = pointerActive
    ? !inEdgeZone || !isPointerOverGameCameraBlock(pointerX, pointerY)
    : false;

  const edgeRampX = !pointerOverField
    ? 0
    : pointerX < CAMERA_EDGE_PAN_ZONE_PX
      ? -(CAMERA_EDGE_PAN_ZONE_PX - pointerX) / CAMERA_EDGE_PAN_ZONE_PX
      : pointerX > viewportWidth - CAMERA_EDGE_PAN_ZONE_PX
        ? (pointerX - (viewportWidth - CAMERA_EDGE_PAN_ZONE_PX)) /
          CAMERA_EDGE_PAN_ZONE_PX
        : 0;
  const edgeRampZ = !pointerOverField
    ? 0
    : pointerY < CAMERA_EDGE_PAN_ZONE_PX
      ? -(CAMERA_EDGE_PAN_ZONE_PX - pointerY) / CAMERA_EDGE_PAN_ZONE_PX
      : pointerY > viewportHeight - CAMERA_EDGE_PAN_ZONE_PX
        ? (pointerY - (viewportHeight - CAMERA_EDGE_PAN_ZONE_PX)) /
          CAMERA_EDGE_PAN_ZONE_PX
        : 0;

  // Edge ramp is screen space (z = down); boost the horizontal component,
  // then rotate into world XZ. The diagonal cap below still applies.
  const boostedEdgeRampX = edgeRampX * CAMERA_EDGE_PAN_HORIZONTAL_SPEED;
  edgePanVector.set(0, 0, 0);
  edgePanVector.addScaledVector(panRight, boostedEdgeRampX);
  edgePanVector.addScaledVector(panUp, -edgeRampZ);
  if (edgePanVector.lengthSq() > 1) {
    edgePanVector.normalize();
  }
  moveVector.add(edgePanVector);

  // Clamp (not normalize) so the edge ramp's partial magnitude survives —
  // normalizing would flatten partial edge inputs to full speed.
  if (moveVector.lengthSq() > 1) {
    moveVector.normalize();
  }
  if (moveVector.lengthSq() > 0) {
    moveVector.multiplyScalar(travel);
    target.add(moveVector);
  }
};
export const seatRig = (camera: Camera, target: Vector3, height: number) => {
  const yaw = CAMERA_FIXED_YAW_RAD;
  camera.rotation.set(CAMERA_FIXED_PITCH_RAD, yaw, 0);
  const distance = height * CAMERA_ZOOM_Z_RATIO;
  camera.position.set(
    target.x + Math.sin(yaw) * distance,
    height,
    target.z + Math.cos(yaw) * distance
  );
};
