import { useCallback, memo, type FC, type ReactNode } from "react";
import {
  Box3,
  Euler,
  Group,
  Mesh,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";

import {
  ENEMY_MODEL_ROTATION_Y,
  ENEMY_MODELS,
  type EnemyModelSpec,
} from "../../constants/models";
import type { EnemyType } from "../../core/types/game";
import {
  unifiedEnergyAccentsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { bakeStaticModel } from "../../utils/bakeStaticModel";
import { unifyEnergyAccents } from "../../utils/unifyEnergyAccents";
import { applyModelSurfaceGrain } from "../../utils/modelSurfaceGrain";
import { ModelLoader } from "./ModelLoader";

// Shared, cached scratch vectors for the one-time recenter math (enemies
// spawn a handful at a time; the vectors are reused and are not per-frame).
const _center = new Vector3();
const _size = new Vector3();
const _offset = new Vector3();
const _quat = new Quaternion();
const _euler = new Euler();

// The walk rig animates the leg pivots by rotation, so the legs must stay
// unmerged (and unrenamed): any mesh under a `Leg_L` / `Leg_R` node is kept
// as-is.
const isUnderLegPivot = (object: Object3D): boolean => {
  let node: Object3D | null = object;
  while (node !== null) {
    if (node.name.startsWith("Leg_L") || node.name.startsWith("Leg_R")) {
      return true;
    }
    node = node.parent;
  }
  return false;
};

/**
 * Rescales a model so its largest span equals `size`, recenters it on the
 * origin, then yaws it so the nose points down the group's local +X (the
 * enemy's direction of travel). The source node is baked (same-material static
 * meshes merged, legs excluded) and cloned, so the cached GLTF (shared by
 * every enemy) is never mutated; the clone only *references* the shared
 * geometry/material, so it needs no dispose on unmount.
 */
const prepareModel = (
  source: Object3D,
  size: number,
  rotationY: number
): Group => {
  source.updateWorldMatrix(true, true);
  const box = new Box3().setFromObject(source);
  box.getCenter(_center);
  box.getSize(_size);
  const maxSpan = Math.max(_size.x, _size.y, _size.z);
  const scale = maxSpan > 0 ? size / maxSpan : 1;
  // Offset = -(scale) * R * center: the center is rotated into the target
  // orientation before being negated, so the recentered model stays centered
  // for any yaw.
  _euler.set(0, rotationY, 0);
  _quat.setFromEuler(_euler);
  _offset.copy(_center).multiplyScalar(scale).applyQuaternion(_quat).negate();

  const group = new Group();
  group.position.copy(_offset);
  group.quaternion.copy(_quat);
  group.scale.setScalar(scale);
  const clone = bakeStaticModel(source, isUnderLegPivot);
  // Enemy models are physical, so let them cast and receive shadows like the
  // other enemy bodies (the plain sphere fallback gets the same flags in Enemy).
  clone.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      (child as Mesh).castShadow = true;
      (child as Mesh).receiveShadow = true;
    }
  });
  group.add(clone);
  return group;
};

type EnemyModelProps = {
  type: EnemyType;
  size: number;
  fallback: ReactNode;
  onModelReady?: (object: Object3D | null) => void;
  /**
   * Optional GLB override for this enemy's body (the level boss carries its
   * own model; absent = the type's default from `ENEMY_MODELS`).
   */
  model?: EnemyModelSpec;
};

/**
 * Renders the 3D model of an enemy type as the body. Loading, node extraction,
 * and Suspense isolation are all delegated to the generic `ModelLoader`; this
 * component only supplies the shared `prepare` transform (scale to the body's
 * diameter, recenter, and yaw the nose into the direction of travel). `size`
 * is the enemy body radius; `type` picks the model from `ENEMY_MODELS`.
 */
export const EnemyModel: FC<EnemyModelProps> = memo(
  ({ type, size, fallback, onModelReady, model: modelOverride }) => {
    const model: EnemyModelSpec = modelOverride ?? ENEMY_MODELS[type];
    // The unified-energy setting recolors the model's emissive accents toward
    // the planet's cyan ramp; read it here so the prepare callback re-runs when
    // the setting flips (the model is rebuilt, not mutated in place).
    const unifiedEnergy = useSettingsStore(unifiedEnergyAccentsSelector);
    const prepare = useCallback(
      (source: Object3D) => {
        const group = prepareModel(source, size * 2, ENEMY_MODEL_ROTATION_Y);
        if (unifiedEnergy) {
          unifyEnergyAccents(group);
        }
        // The shared regolith grain weathers the armor so the enemy reads as
        // stone sitting on the planet.
        applyModelSurfaceGrain(group);
        return group;
      },
      [size, unifiedEnergy]
    );
    return (
      <ModelLoader
        url={model.url}
        node={model.node}
        prepare={prepare}
        fallback={fallback}
        onObjectReady={onModelReady}
      />
    );
  }
);

EnemyModel.displayName = "EnemyModel";
