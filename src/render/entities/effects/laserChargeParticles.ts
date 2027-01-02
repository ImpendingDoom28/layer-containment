import {
  AdditiveBlending,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  MathUtils,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  type Vector3Like,
} from "three";

import { LASER_DISCHARGE_DURATION } from "../../../game/constants/laserCharge";

const MOTE_COUNT = 14;
const moteGeometry = new OctahedronGeometry();
const pose = new Object3D();
const tint = new Color();
const cyan = new Color("#31dfff");
const white = new Color("#ecffff");

export const createLaserChargeParticles = () => {
  const mesh = new InstancedMesh(
    moteGeometry,
    new MeshBasicMaterial({
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
    MOTE_COUNT
  );
  mesh.name = "LaserChargeParticles";
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  for (let i = 0; i < MOTE_COUNT; i++) mesh.setColorAt(i, cyan);
  mesh.instanceColor!.setUsage(DynamicDrawUsage);
  return mesh;
};

export const updateLaserChargeParticles = (
  mesh: ReturnType<typeof createLaserChargeParticles>,
  core: Vector3Like,
  muzzle: Vector3Like,
  charge: number,
  dischargeAge: number
): void => {
  const firing = dischargeAge >= 0 && dischargeAge < LASER_DISCHARGE_DURATION;
  const flow = firing ? dischargeAge / LASER_DISCHARGE_DURATION : 0;
  for (let i = 0; i < MOTE_COUNT; i++) {
    const index = i / MOTE_COUNT;
    const leadsShot = i < 5;
    const angle =
      i * 2.39996 +
      2 * Math.PI * (firing ? 1.4 + flow * 0.2 : 1.4 * charge ** 1.35);
    const gather = MathUtils.smoothstep(
      charge,
      index * 0.55,
      index * 0.55 + 0.3
    );
    // A few leading streaks reach the muzzle as the shot forms. The
    // remaining motes follow them out of the core during the discharge.
    const travel = firing
      ? MathUtils.clamp(
          flow * 1.45 - index * 0.42 + (leadsShot ? 0.9 : 0),
          0,
          1
        )
      : leadsShot
        ? MathUtils.smoothstep(charge, 0.64 + index * 0.44, 1) * 0.9
        : 0;
    const radius =
      travel > 0
        ? MathUtils.lerp(0.132, 0.071, travel ** 0.4)
        : MathUtils.lerp(0.155, 0.129, gather);
    const pulse = firing
      ? (0.73 + 0.27 * MathUtils.smoothstep(flow, 0, 0.13)) *
        (1 - MathUtils.smoothstep(travel, 0.78, 1))
      : gather * (0.72 + 0.28 * Math.sin(angle + charge * 10));
    const size = (0.01 + (i % 3) * 0.003) * pulse;
    const coreZ = core.z + (i % 2 === 0 ? -0.031 : 0.05);
    pose.position.set(
      core.x + Math.cos(angle) * radius,
      core.y + Math.sin(angle) * radius,
      MathUtils.lerp(coreZ, muzzle.z, travel)
    );
    pose.rotation.set(0, 0, angle);
    pose.scale.set(size, size, size * (1 + 3 * travel));
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
    mesh.setColorAt(
      i,
      tint
        .copy(cyan)
        .lerp(white, pulse * 0.8)
        .multiplyScalar(pulse)
    );
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;
  mesh.visible = true;
};
