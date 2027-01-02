import { MathUtils, type Camera, type Object3D, type Vector3 } from "three";

export const sampleCometApproach = (
  descendingComets: ReadonlyMap<Object3D, number>,
  camera: Camera,
  rigDistance: number,
  scratch: Vector3
) => {
  camera.updateWorldMatrix(true, false);
  let strength = 0;
  for (const [comet, fade] of descendingComets) {
    comet.getWorldPosition(scratch).applyMatrix4(camera.matrixWorldInverse);
    if (scratch.z >= 0) continue;

    const distance = scratch.length() / rigDistance;
    const proximity = 1 - MathUtils.smoothstep(distance, 0.45, 1.17);
    if (proximity === 0) continue;

    scratch.applyMatrix4(camera.projectionMatrix);
    if (Math.abs(scratch.z) > 1) continue;
    const edge = Math.max(Math.abs(scratch.x), Math.abs(scratch.y));
    const onScreen = 1 - MathUtils.smoothstep(edge, 0.75, 1);
    strength = Math.max(strength, fade * proximity * onScreen);
  }
  return strength;
};
