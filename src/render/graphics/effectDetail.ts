import type { Camera, Object3D, Vector3 } from "three";

import type { LodMode } from "../contexts/LodContext";
import { LEVEL_DISTANCES, LOD_HYSTERESIS } from "./lod";

export type EffectDetail = 0 | 1 | 2;

/** Omit the previous tier for short effects that select detail on spawn. */
export const selectEffectDetail = (
  distance: number,
  previous?: EffectDetail
): EffectDetail => {
  const [, medium, far] = LEVEL_DISTANCES;
  if (distance >= far * (previous === 2 ? 1 - LOD_HYSTERESIS : 1)) return 2;
  if (distance >= medium * (previous === 1 ? 1 - LOD_HYSTERESIS : 1)) return 1;
  return 0;
};

export const sampleEffectDetail = (
  mode: LodMode,
  camera: Camera,
  object: Object3D,
  scratch: Vector3,
  previous?: EffectDetail
): EffectDetail => {
  if (mode === "none") return 0;
  object.getWorldPosition(scratch);
  camera.updateWorldMatrix(true, false);
  const matrix = camera.matrixWorld.elements;
  const distance = Math.hypot(
    scratch.x - matrix[12],
    scratch.y - matrix[13],
    scratch.z - matrix[14]
  );
  return selectEffectDetail(distance, previous);
};
