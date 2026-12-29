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
import { bakeStaticModel } from "../../utils/bakeStaticModel";
import { applyCloudShadowToObject } from "../../utils/cloudShadow";
import { ModelLoader } from "./ModelLoader";

// Shared scratch vectors for the one-time recenter math (not per-frame).
const _center = new Vector3();
const _size = new Vector3();
const _offset = new Vector3();
const _quat = new Quaternion();
const _euler = new Euler();

// The walk rig animates the leg pivots, so meshes under `Leg_L`/`Leg_R` stay
// unmerged.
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

/** Rescales, recenters, and yaws the model so the nose points down local +X. The source is baked and cloned, so the cached GLTF is never mutated and the clone needs no dispose (it only references the shared geometry/material). */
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
  // Offset = -(scale) * R * center: the center is rotated before negating, so
  // the model stays centered for any yaw.
  _euler.set(0, rotationY, 0);
  _quat.setFromEuler(_euler);
  _offset.copy(_center).multiplyScalar(scale).applyQuaternion(_quat).negate();

  const group = new Group();
  group.position.copy(_offset);
  group.quaternion.copy(_quat);
  group.scale.setScalar(scale);
  const clone = bakeStaticModel(source, isUnderLegPivot);
  // Enemy models cast and receive shadows like the other enemy bodies.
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
  /** Optional GLB override; absent = the type's default from `ENEMY_MODELS`. */
  model?: EnemyModelSpec;
  /** The planet radius for the analytical cloud shadow; absent (or non-positive)
   * leaves the body unshaded (the editor scene has no cloud shell). */
  planetRadius?: number;
};

/** Renders an enemy type's 3D model as the body; loading and Suspense isolation are delegated to `ModelLoader`. `size` is the body radius. */
export const EnemyModel: FC<EnemyModelProps> = memo(
  ({ type, size, fallback, onModelReady, model: modelOverride, planetRadius }) => {
    const model: EnemyModelSpec = modelOverride ?? ENEMY_MODELS[type];
    const prepare = useCallback(
      (source: Object3D) => {
        const group = prepareModel(source, size * 2, ENEMY_MODEL_ROTATION_Y);
        // Each enemy owns its material clones, so the shared GLTF parse (and the
        // HUD preview) is never shaded; the spawn/phase effects clone the owned
        // copies transiently and restore them on settle.
        applyCloudShadowToObject(group, planetRadius);
        return group;
      },
      [size, planetRadius]
    );
    return (
      <ModelLoader
        url={model.url}
        node={model.node}
        lodVariants={model.lod}
        prepare={prepare}
        fallback={fallback}
        onObjectReady={onModelReady}
        lod
      />
    );
  }
);

EnemyModel.displayName = "EnemyModel";
