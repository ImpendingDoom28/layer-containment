import { Color, Object3D, Vector3, type InstancedMesh } from "three";

import type { EffectDetail } from "../../graphics/effectDetail";

const COUNTS = [36, 22, 12];
const UP = new Vector3(0, 1, 0);
const COLD = new Color("#372f31");
const HOT = new Color(3.8, 0.55, 0.046);

export const makeShardSeeds = (random = Math.random) =>
  Array.from({ length: COUNTS[0] }, (_, i) => {
    const angle = random() * Math.PI * 2;
    const spark = i % 3 !== 0;
    return {
      x: Math.cos(angle),
      z: Math.sin(angle),
      travel: (spark ? 1.3 : 0.57) + random() * 1.04,
      rise: 0.21 + random() ** 2 * 0.94,
      scale: spark ? 0.009 + random() * 0.013 : 0.034 + random() * 0.068,
      spin: 6 + random() * 11,
      phase: random(),
      spark,
    };
  });

// One bounded batch changes from shedding slag to the ballistic impact fan.
// All poses are absolute so pauses and skipped frames need no integration.
export const createDebrisAnimator = (
  seeds: ReturnType<typeof makeShardSeeds>,
  incoming: Vector3
) => {
  const pose = new Object3D();
  const velocity = new Vector3();
  const tint = new Color();
  const across = new Vector3().crossVectors(UP, incoming).normalize();
  const vertical = new Vector3().crossVectors(incoming, across);

  return (
    mesh: InstancedMesh,
    head: Vector3,
    elapsed: number,
    impact: number,
    detail: EffectDetail
  ) => {
    const flying = impact < 0;
    mesh.count = flying ? COUNTS[detail] / 2 : COUNTS[detail];
    for (let i = 0; i < mesh.count; i++) {
      const s = seeds[i];
      let age: number;
      if (flying) {
        age = (elapsed * 1.8 + s.phase) % 1;
        const spread = 0.32 + age * s.travel * 0.61;
        pose.position
          .copy(head)
          .addScaledVector(incoming, 0.31 + age * 4.4)
          .addScaledVector(across, s.x * spread)
          .addScaledVector(vertical, s.z * spread);
        velocity.copy(incoming);
      } else {
        age = Math.min(1, impact * (1 + s.phase * 0.46));
        const x = s.x * s.travel - incoming.x * 0.54;
        const z = s.z * s.travel - incoming.z * 0.54;
        pose.position.set(
          x * age,
          (0.23 + 4 * s.rise * age) * (1 - age),
          z * age
        );
        velocity.set(x, 4 * s.rise * (1 - 2 * age) - 0.23, z).normalize();
      }
      const size = s.scale * Math.min(1, (1 - age) * 3);
      if (s.spark) {
        pose.quaternion.setFromUnitVectors(UP, velocity);
        pose.scale.set(size, size * (flying ? 7 : 4.5), size);
      } else {
        const spin = elapsed * s.spin + s.phase * 6;
        pose.rotation.set(spin, spin * 0.7, s.phase);
        pose.scale.set(size, size * 0.58, size * 1.53);
      }
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
      const heat = s.spark ? 1 - age * 0.85 : 0.12 * (1 - age) ** 3;
      mesh.setColorAt(i, tint.copy(COLD).lerp(HOT, heat));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
};
