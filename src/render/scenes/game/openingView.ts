import type { PathWaypoint } from "../../../game/types/game";
import {
  CAMERA_FIXED_YAW_RAD,
  CAMERA_START_HEIGHT,
} from "../../constants/cameraControls";
import { clampZoom } from "../shared/rigMovement";

// At the fixed 45° pitch, keep the nearest strike about two thirds of
// the way from screen center to the lower edge, leaving room for ejecta.
// Only set the initial pose. There is no tracking during flight or play.
export const openingView = (paths: PathWaypoint[][]) => {
  const sin = Math.sin(CAMERA_FIXED_YAW_RAD);
  const cos = Math.cos(CAMERA_FIXED_YAW_RAD);
  let nearest = 0;
  let left = 0;
  let right = 0;
  for (const [start] of paths) {
    if (!start) continue;
    nearest = Math.max(nearest, start.x * sin + start.z * cos);
    const across = start.x * cos - start.z * sin;
    left = Math.min(left, across);
    right = Math.max(right, across);
  }

  // On longer routes dolly back first to keep the core in the picture.
  const height = clampZoom(Math.max(CAMERA_START_HEIGHT, nearest * 1.4));
  const toward = nearest - height * 0.4;
  if (toward <= 0) return undefined;
  const across = (left + right) / 2;
  return {
    x: toward * sin + across * cos,
    z: toward * cos - across * sin,
    height,
  };
};
