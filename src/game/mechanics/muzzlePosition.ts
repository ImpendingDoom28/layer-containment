import { Vector3 } from "three";

import type { TowerType } from "../types/game";
import {
  flatFieldToSphereSurface,
  getSurfaceQuaternion,
} from "../level/planetSurfaceMapping";

export const SNIPER_MODEL_SCALE = 0.9 / 0.92;

// Rest pivot height and model scale after fitting the chassis to 90% of
// one tile. The model parity test checks these against the shipped GLBs.
const mounts: Record<Exclude<TowerType, "relay">, [number, number]> = {
  brl: [0.285, 0.75],
  basic: [0.342, 0.9],
  chain: [(0.9 * 2) / 3.05, 0.9 / 3.05],
  laser: [0.342, 0.9],
  sniper: [0, SNIPER_MODEL_SCALE],
  slow: [0.38, 1],
};

const up = new Vector3(0, 1, 0);

// Project into the same planet-local frame as targets and projectile pools.
// Menu spin, model LOD, idle scans and recoil never enter this calculation.
export const muzzlePosition = (
  type: keyof typeof mounts,
  tip: { x: number; y: number; z: number },
  yaw: number,
  position: { x: number; z: number },
  radius: number,
  tileSize: number,
  out: Vector3
) => {
  const [height, scale] = mounts[type];
  const { surfacePoint, normal } = flatFieldToSphereSurface(
    position.x,
    position.z,
    radius
  );
  out.set(tip.x, tip.y, tip.z).multiplyScalar(scale).applyAxisAngle(up, yaw);
  out.y += height;
  return out
    .multiplyScalar(tileSize)
    .applyQuaternion(getSurfaceQuaternion(normal))
    .add(surfacePoint);
};
