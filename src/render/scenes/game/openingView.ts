import type { PathWaypoint } from "../../../game/types/game";
import {
  CAMERA_FIXED_PITCH_RAD,
  CAMERA_FIXED_YAW_RAD,
  CAMERA_FOV,
  CAMERA_START_HEIGHT,
} from "../../constants/cameraControls";
import { clampZoom } from "../shared/rigMovement";

const sinYaw = Math.sin(CAMERA_FIXED_YAW_RAD);
const cosYaw = Math.cos(CAMERA_FIXED_YAW_RAD);
const sinPitch = Math.sin(-CAMERA_FIXED_PITCH_RAD);
const cosPitch = Math.cos(CAMERA_FIXED_PITCH_RAD);
const slope = Math.tan((CAMERA_FOV * Math.PI) / 360);

const across = ({ x, z }: PathWaypoint) => x * cosYaw - z * sinYaw;
const toward = ({ x, z }: PathWaypoint) => x * sinYaw + z * cosYaw;

const fromView = (x: number, z: number, height: number) => ({
  x: x * cosYaw + z * sinYaw,
  z: -x * sinYaw + z * cosYaw,
  height,
});

const fitHeight = (
  endpoints: PathWaypoint[],
  centerX: number,
  centerZ: number,
  aspect: number
) => {
  let height = CAMERA_START_HEIGHT;
  for (const point of endpoints) {
    const x = across(point) - centerX;
    const z = toward(point) - centerZ;
    const y = point.y + 0.5;
    // Leave room around the projected centers for the portal and core models.
    const neededDepth = Math.max(
      Math.abs(x) / (slope * aspect * 0.8),
      Math.abs(y * cosPitch - z * sinPitch) / (slope * 0.9)
    );
    // At the locked pitch, the ground target is height / sin(pitch) away.
    height = Math.max(
      height,
      sinPitch * (neededDepth + z * cosPitch + y * sinPitch)
    );
  }
  return height;
};

export const openingView = (paths: PathWaypoint[][], aspect = 16 / 9) => {
  const endpoints: PathWaypoint[] = [];
  let nearest = 0;
  let left = 0;
  let right = 0;
  for (const path of paths) {
    const start = path[0];
    if (!start) continue;
    endpoints.push(start, path[path.length - 1]);
    nearest = Math.max(nearest, toward(start));
    const x = across(start);
    left = Math.min(left, x);
    right = Math.max(right, x);
  }

  // Prefer the original framing, which leaves room below the nearest strike.
  const height = clampZoom(Math.max(CAMERA_START_HEIGHT, nearest * 1.4));
  const z = Math.max(0, nearest - height * 0.4);
  const x = z > 0 ? (left + right) / 2 : 0;
  if (fitHeight(endpoints, x, z, aspect) <= height) {
    return z > 0 ? fromView(x, z, height) : undefined;
  }

  // When the viewport crops an endpoint, include the cores when centering.
  const horizontal = endpoints.map(across);
  const depth = endpoints.map(toward);
  const centerX = (Math.min(...horizontal) + Math.max(...horizontal)) / 2;
  const centerZ = (Math.min(...depth) + Math.max(...depth)) / 2;
  return fromView(centerX, centerZ, fitHeight(endpoints, centerX, centerZ, aspect));
};
