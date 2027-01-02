import { Quaternion, Vector3 } from "three";

import {
  flatFieldToSphereSurface,
  getSurfaceQuaternion,
} from "../../game/level/planetSurfaceMapping";
import type { PathWaypoint } from "../../game/types/game";

export const PORTAL_CENTER_HEIGHT = 0.5;
// The waypoint slab extends 0.02 above pathYOffset. Clear its upper face.
export const ROAD_CONTACT = 0.024;

// The aperture faces local +Z. The spawn funnel travels along local +X.
export const getPortalPose = (
  wp: PathWaypoint,
  radius: number,
  pathYaw: number
) => {
  const { surfacePoint, normal } = flatFieldToSphereSurface(wp.x, wp.z, radius);
  const center = surfacePoint.addScaledVector(
    normal,
    wp.y + PORTAL_CENTER_HEIGHT
  );
  const yaw = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    pathYaw + Math.PI / 2
  );
  return {
    position: center.toArray(),
    quaternion: getSurfaceQuaternion(normal).multiply(yaw),
    surfaceNormal: normal.toArray(),
  };
};
