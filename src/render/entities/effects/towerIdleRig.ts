import {
  MathUtils,
  MeshStandardMaterial,
  type Mesh,
  type Object3D,
} from "three";

import {
  LASER_CHARGE_DURATION,
  LASER_DISCHARGE_DURATION,
} from "../../../game/constants/laserCharge";
import type { Tower as TowerInstance } from "../../../game/types/game";
import { FRUSTUM_CULL_SNAPSHOT_EXCLUDE } from "../../graphics/frustumCulling";
import { mirrorNodeTransformAcrossLodLevels } from "../../graphics/lod";

// Idle motion: slow sines on the pause-aware simulation clock with a
// per-tower phase offset. The scan fades in over SCAN_FADE_IN and is timed
// from the moment the tower goes idle, so it starts from the held yaw.
const SCAN_AMPLITUDE = 0.28;
const SCAN_SPEED = 0.35;
const SCAN_FADE_IN = 1.2;
// Bob amplitude in world units, converted to model-local at registration.
const BOB_WORLD_AMPLITUDE = 0.01;
const BOB_SPEED = 1.1;
const BREATH_AMPLITUDE = 0.25;
const BREATH_SPEED = 0.9;

// Tower ids hashed by the golden angle so consecutive ids separate.
const phaseForTower = (towerId: number): number =>
  (towerId * 2.399963229728653) % (Math.PI * 2);

type IdleEmissive = {
  material: MeshStandardMaterial;
  /** Rest emissive intensity the breathing oscillates around. */
  base: number;
  chargeBoost?: number;
};

export type TowerIdleRig = {
  towerId: number;
  /**
   * The animated top piece (turret node or relay's pulse array); `null` for a
   * model without one — the emissive breathing still runs.
   */
  topNode: Object3D | null;
  /** Rest local Y, captured at registration. */
  restY: number;
  /** Bob amplitude in the top node's local units. */
  bobAmplitude: number;
  /** Per-tower clones of the emissive materials. */
  emissives: IdleEmissive[];
  hasChargeLights?: boolean;
  coreLenses?: { node: Object3D; restAngle: number }[];
  phase: number;
  /** The yaw the scan oscillates around. */
  heldYaw: number;
  /** Sim time the tower went idle (drives the fade-in). */
  idleSince: number | null;
  /**
   * The named top node mirrored into every LOD level (the turret / relay
   * array): the sim and the idle scan drive the level-0 node, and the mirror
   * keeps the same node in the decimated levels at the same pose, so a level
   * switch never snaps the turret back to its baked rest. `null` when the
   * model has no top node or renders without LOD levels.
   */
  mirroredTopNodes: Object3D[] | null;
};

// Keyed by tower id; the shared driver iterates this from one `useFrame`.
const idleRigs = new Map<number, TowerIdleRig>();

export const getTowerIdleRigs = (): ReadonlyMap<number, TowerIdleRig> =>
  idleRigs;

/**
 * Clones emissive materials per tower so breathing is independent without
 * touching the shared GLTF materials. Clones share the shader program.
 */
const cloneEmissiveMaterials = (root: Object3D): IdleEmissive[] => {
  const clones = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const remapped = materials.map((material) => {
      if (
        !(material instanceof MeshStandardMaterial) ||
        (material.emissive.r === 0 &&
          material.emissive.g === 0 &&
          material.emissive.b === 0)
      ) {
        return material;
      }
      let clone = clones.get(material);
      if (!clone) {
        clone = material.clone();
        clones.set(material, clone);
      }
      return clone;
    });
    mesh.material = Array.isArray(mesh.material) ? remapped : remapped[0];
  });
  return [...clones.values()].map((material) => ({
    material,
    base: material.emissiveIntensity,
    chargeBoost: material.name === "laser • focusing lens" ? 4.6 : 0,
  }));
};

/** Registers a tower for idle animation; returns the unregister callback. */
export const registerTowerIdleAnimation = (
  tower: TowerInstance,
  modelGroup: Object3D
): (() => void) => {
  unregisterTowerIdleAnimation(tower.id);
  const topNodeName = tower.muzzle?.turretNode ?? tower.idleNode;
  const topNode = topNodeName
    ? (modelGroup.getObjectByName(topNodeName) ?? null)
    : null;
  // Excluded from the culling staleness snapshot: the displacement is
  // centimeters, far inside the culling margin.
  if (topNode) topNode.userData[FRUSTUM_CULL_SNAPSHOT_EXCLUDE] = true;
  const modelScale = modelGroup.scale.x || 1;
  // Mirror the top node's pose into the LOD's other levels (the tower model
  // renders through an `LOD` when it is not a preview): the sim drives the
  // level-0 node's yaw, and the mirror carries it to the decimated levels so
  // a level switch never snaps the turret back to its baked rest.
  const mirroredTopNodes = topNode
    ? mirrorNodeTransformAcrossLodLevels(modelGroup, topNode.name, topNode)
    : null;
  // The mirrored pivots swing every frame too, so they carry the same
  // culling-snapshot exclusion (otherwise the bounding-sphere re-measure
  // would run every frame on the mirror writes).
  if (mirroredTopNodes) {
    for (const mirror of mirroredTopNodes) {
      mirror.userData[FRUSTUM_CULL_SNAPSHOT_EXCLUDE] = true;
    }
  }
  const emissives = cloneEmissiveMaterials(modelGroup);
  const coreLenses: NonNullable<TowerIdleRig["coreLenses"]> = [];
  if (tower.type === "laser") {
    modelGroup.traverse((node) => {
      if (node.name === "Laser_CoreLens") {
        coreLenses.push({ node, restAngle: node.rotation.z });
      }
    });
  }
  const rig: TowerIdleRig = {
    towerId: tower.id,
    topNode,
    restY: topNode?.position.y ?? 0,
    bobAmplitude: BOB_WORLD_AMPLITUDE / modelScale,
    emissives,
    hasChargeLights: emissives.some(({ chargeBoost }) => !!chargeBoost),
    coreLenses,
    phase: phaseForTower(tower.id),
    heldYaw: topNode?.rotation.y ?? 0,
    idleSince: null,
    mirroredTopNodes,
  };
  idleRigs.set(tower.id, rig);
  return () => unregisterTowerIdleAnimation(tower.id);
};

export const unregisterTowerIdleAnimation = (towerId: number): void => {
  const rig = idleRigs.get(towerId);
  if (!rig) return;
  idleRigs.delete(towerId);
  if (rig.topNode) {
    // Restore the baseline so a later re-registration captures the rest pose.
    rig.topNode.position.y = rig.restY;
    delete rig.topNode.userData[FRUSTUM_CULL_SNAPSHOT_EXCLUDE];
  }
  if (rig.mirroredTopNodes) {
    for (const mirror of rig.mirroredTopNodes) {
      delete mirror.userData[FRUSTUM_CULL_SNAPSHOT_EXCLUDE];
    }
  }
  rig.coreLenses?.forEach(({ node, restAngle }) => {
    node.rotation.z = restAngle;
  });
  for (const { material, base } of rig.emissives) {
    material.emissiveIntensity = base;
    material.dispose();
  }
};

/**
 * Advances idle motion to `simTime`. While `isAiming` the scan tracks the
 * yaw; `reducedMotion` restores the rest pose.
 */
export const updateTowerIdleRig = (
  rig: TowerIdleRig,
  simTime: number,
  isAiming: boolean,
  reducedMotion: boolean,
  chargeStartedAt = -1,
  combatTime = simTime,
  dischargeRemaining = 0
): void => {
  const { topNode } = rig;
  const holdsAim = isAiming || dischargeRemaining > 0;
  const chargeProgress =
    reducedMotion || chargeStartedAt < 0
      ? 0
      : MathUtils.clamp(
          (combatTime - chargeStartedAt) / LASER_CHARGE_DURATION,
          0,
          1
        );
  // One accelerating turn brings the lens back into alignment at full charge.
  // Drive every LOD from the same clock and rest angle.
  if (rig.coreLenses?.length) {
    const turn = Math.PI * 2 * chargeProgress ** 1.35;
    for (const { node, restAngle } of rig.coreLenses) {
      const angle = restAngle + turn;
      if (node.rotation.z !== angle) node.rotation.z = angle;
    }
  }
  if (reducedMotion) {
    if (topNode) {
      topNode.position.y = rig.restY;
      if (holdsAim) rig.heldYaw = topNode.rotation.y;
      else topNode.rotation.y = rig.heldYaw;
      copyNodePose(rig.mirroredTopNodes, topNode);
    }
    for (const { material, base } of rig.emissives) {
      material.emissiveIntensity = base;
    }
    rig.idleSince = null;
    return;
  }

  const breath =
    1 + BREATH_AMPLITUDE * Math.sin(BREATH_SPEED * simTime + rig.phase);
  const charge = Math.max(
    MathUtils.smoothstep(chargeProgress, 0, 1),
    (0.65 * dischargeRemaining) / LASER_DISCHARGE_DURATION
  );
  for (const { material, base, chargeBoost = 0 } of rig.emissives) {
    material.emissiveIntensity = base * breath + chargeBoost * charge;
  }

  if (!topNode) return;
  topNode.position.y =
    dischargeRemaining > 0
      ? rig.restY
      : rig.restY +
        rig.bobAmplitude * Math.sin(BOB_SPEED * simTime + rig.phase);

  if (holdsAim) {
    rig.heldYaw = topNode.rotation.y;
    rig.idleSince = null;
    copyNodePose(rig.mirroredTopNodes, topNode);
    return;
  }
  if (rig.idleSince === null) rig.idleSince = simTime;
  const fadeIn = Math.min(1, (simTime - rig.idleSince) / SCAN_FADE_IN);
  // Timed from idle, so the scan starts from the held yaw (the middle).
  topNode.rotation.y =
    rig.heldYaw +
    SCAN_AMPLITUDE * fadeIn * Math.sin(SCAN_SPEED * (simTime - rig.idleSince));
  copyNodePose(rig.mirroredTopNodes, topNode);
};

/**
 * Copies the level-0 top node's transform into the mirrored nodes of the LOD's
 * other levels (no-op when the model renders without LOD levels). Called after
 * every pose write so the decimated levels always carry the current aim / bob.
 */
const copyNodePose = (mirrored: Object3D[] | null, source: Object3D): void => {
  if (!mirrored) return;
  for (const node of mirrored) {
    node.position.copy(source.position);
    node.quaternion.copy(source.quaternion);
    node.scale.copy(source.scale);
  }
};
