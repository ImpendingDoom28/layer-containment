import {
  Group,
  MathUtils,
  Mesh,
  Quaternion,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Object3D,
} from "three";

import {
  sniperCaseGeometry,
  sniperCaseMaterial,
} from "../../graphics/sniperRound";
import { getGlowTexture } from "./primitives/glowTextures";

const EJECTION_DELAY = 0.1;
const CASE_LIFETIME = 1.45;
const SMOKE_LIFETIME = 0.56;
const GRAVITY = 8;
const UPWARD_SPEED = 0.82;
const SIDE_SPEED = 1.55;
const FLOOR = 0.031;

export const createSniperCaseEjection = () => {
  const group = new Group();
  group.name = "SniperCaseEjection";
  group.visible = false;
  const casing = new Mesh(sniperCaseGeometry, sniperCaseMaterial);
  casing.name = "SniperSpentCase";
  casing.raycast = () => null;
  group.add(casing);
  const smoke = Array.from({ length: 3 }, () => {
    const puff = new Sprite(
      new SpriteMaterial({
        map: getGlowTexture(),
        color: "#b8b5ac",
        opacity: 0,
        transparent: true,
        depthWrite: false,
      })
    );
    puff.raycast = () => null;
    group.add(puff);
    return puff;
  });

  const origin = new Vector3();
  const side = new Vector3();
  const barrelRotation = new Quaternion();
  const parentRotation = new Quaternion();
  const scaleScratch = new Vector3();
  let scale = 1;
  let landing = 0;
  let yaw = 0;

  const launch = (barrel: Object3D, parent: Object3D) => {
    parent.add(group);
    // Snapshot the receiver in the footing's frame so the spent case stays
    // on its own path while the turret turns or the displayed LOD changes.
    barrel.localToWorld(origin.set(0.164, 0.056, -0.12));
    parent.worldToLocal(origin);
    barrel.getWorldQuaternion(barrelRotation);
    parent.getWorldQuaternion(parentRotation).invert();
    side
      .set(1, 0, 0)
      .applyQuaternion(barrelRotation)
      .applyQuaternion(parentRotation);
    scale =
      barrel.getWorldScale(scaleScratch).x /
      parent.getWorldScale(scaleScratch).x;
    yaw = Math.atan2(side.x, side.z);
    landing =
      (UPWARD_SPEED +
        Math.sqrt(
          UPWARD_SPEED ** 2 +
            2 * GRAVITY * Math.max(0, origin.y / scale - FLOOR)
        )) /
      GRAVITY;
    casing.scale.setScalar(scale);
  };

  const update = (sinceShot: number) => {
    const age = sinceShot - EJECTION_DELAY;
    group.visible = group.parent !== null && age >= 0 && age < CASE_LIFETIME;
    if (!group.visible) return;

    const airborne = Math.min(age, landing);
    const bounce = MathUtils.clamp((age - landing) / 0.18, 0, 1);
    const travel = scale * (SIDE_SPEED * airborne + 0.12 * bounce);
    casing.position.copy(origin).addScaledVector(side, travel);
    casing.position.y =
      age < landing
        ? origin.y + scale * (UPWARD_SPEED * age - (GRAVITY * age * age) / 2)
        : scale * (FLOOR + 0.068 * Math.sin(Math.PI * bounce));
    const settle = MathUtils.smoothstep(age, landing - 0.09, landing);
    casing.rotation.set(
      0,
      yaw,
      MathUtils.lerp(0.5 + 11 * airborne, Math.PI * 1.5, settle)
    );

    for (const [i, puff] of smoke.entries()) {
      const progress = (age - i * 0.045) / SMOKE_LIFETIME;
      puff.visible = progress >= 0 && progress < 1;
      if (!puff.visible) continue;
      puff.position
        .copy(origin)
        .addScaledVector(side, scale * (0.09 + progress * (0.19 + i * 0.045)));
      puff.position.y += scale * (0.045 + progress * (0.22 + i * 0.028));
      puff.scale.setScalar(scale * (0.17 + 0.29 * progress));
      puff.material.opacity = (0.37 - i * 0.048) * (1 - progress) ** 2;
    }
  };

  const dispose = () => {
    group.removeFromParent();
    for (const puff of smoke) puff.material.dispose();
  };

  return { launch, update, dispose };
};
