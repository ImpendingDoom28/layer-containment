import { useRef, useCallback } from "react";
import { Matrix4, Quaternion, Vector3 } from "three";

import {
  flatFieldToSphereSurface,
  getFacingQuaternionOnSphere,
  getSurfaceQuaternion,
} from "../../game/level/planetSurfaceMapping";

export const useEnemyFooting = (radius: number) => {
  const scratchSurface = useRef(new Vector3());
  const scratchNormal = useRef(new Vector3());
  const scratchGroupPos = useRef(new Vector3());
  const scratchQuat = useRef(new Quaternion());
  // Scratch facing quaternion: local +x along the stored facing, +y the surface normal.
  const scratchFacingQuat = useRef(new Quaternion());
  const scratchFacingMatrix = useRef(new Matrix4());
  const applySphereFooting = useCallback(
    (
      worldX: number,
      worldZ: number,
      pathY: number,
      halfHeight: number,
      facing?: { x: number; z: number }
    ) => {
      flatFieldToSphereSurface(
        worldX,
        worldZ,
        radius,
        scratchSurface.current,
        scratchNormal.current
      );
      scratchGroupPos.current
        .copy(scratchSurface.current)
        .addScaledVector(scratchNormal.current, pathY + halfHeight);
      getSurfaceQuaternion(scratchNormal.current, scratchQuat.current);
      if (facing) {
        getFacingQuaternionOnSphere(
          facing.x,
          facing.z,
          scratchNormal.current,
          scratchFacingMatrix.current,
          scratchFacingQuat.current
        );
      }
      return facing ? scratchFacingQuat.current : scratchQuat.current;
    },
    [radius]
  );
  return { scratchSurface, scratchNormal, scratchGroupPos, applySphereFooting };
};
