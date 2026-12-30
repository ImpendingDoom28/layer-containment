import { useCallback, memo, type FC, type ReactNode } from "react";
import {
  Box3,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Material,
  type Object3D,
} from "three";

import type { TowerModelSpec, TowerType } from "../../game/types/game";
import { applyCloudShadowToObject } from "../graphics/cloudShadow";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import { ModelLoader } from "./ModelLoader";

// Shared scratch state for the one-time recenter math.
const _center = new Vector3();
const _size = new Vector3();
const _box = new Box3();
const _groundBox = new Box3();

// A part "touches the ground" when its bottom is within this tolerance of the
// model's lowest point.
const GROUND_EPSILON = 0.02;

/** World-space bounding box of the parts touching the ground (the chassis/base;
 * turrets are elevated or floating). */
const groundFootprint = (source: Object3D): Box3 => {
  _box.setFromObject(source);
  _groundBox.makeEmpty();
  const min = _box.min.y;
  source.traverse((obj) => {
    if (obj.children.length > 0) return;
    const partBox = new Box3().setFromObject(obj);
    if (partBox.min.y <= min + GROUND_EPSILON) {
      _groundBox.union(partBox);
    }
  });
  return _groundBox;
};

/** Rescales so the **base** footprint fits `size`, recenters on the origin, and
 * grounds the bottom at y = 0. Scale/centering come from the base, not the full
 * box: turrets overhang by design. Source is cloned (shared GLTF never
 * mutated); the clone references shared geometry/material and needs no
 * dispose. */
export const prepareTowerModel = (source: Object3D, size: number): Group => {
  source.updateWorldMatrix(true, true);
  const fullBox = new Box3().setFromObject(source);
  const baseBox = groundFootprint(source);
  const box = baseBox.isEmpty() ? fullBox : baseBox;
  box.getCenter(_center);
  box.getSize(_size);
  const span = Math.max(_size.x, _size.z);
  const scale = span > 0 ? size / span : 1;

  const group = new Group();
  group.scale.setScalar(scale);
  // The model root sits at its baked collection position, so the base center
  // is negated and scaled to pull geometry back to the tile centre.
  group.position.set(
    -_center.x * scale,
    -fullBox.min.y * scale,
    -_center.z * scale,
  );
  const clone = source.clone();
  // Shadow flags are not part of the GLTF; set explicitly.
  clone.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      (child as Mesh).castShadow = true;
      (child as Mesh).receiveShadow = true;
    }
  });
  group.add(clone);
  return group;
};

// "solid" = placed tower; "preview" = translucent ghost; "invalid" = ghost
// tinted destructive; "disabled" = suppressed (desaturated, dimmed).
export type TowerModelVariant = "solid" | "preview" | "invalid" | "disabled";

// Ghost opacity, matching the old primitive preview.
const PREVIEW_OPACITY = 0.5;
// Disabled look: more transparent than the preview, emissive crushed.
const DISABLED_OPACITY = 0.45;
const DISABLED_SATURATION = 0.25;

type GhostMaterials = (Material | Material[])[];

const makeGhostMaterial = (
  original: Material,
  variant: TowerModelVariant
): Material => {
  const mat = original.clone();
  mat.transparent = true;
  if (variant === "disabled") {
    mat.opacity = DISABLED_OPACITY;
    if (mat instanceof MeshStandardMaterial) {
      mat.color.lerp(new Color("#8a94a6"), DISABLED_SATURATION);
      mat.emissiveIntensity = 0.05;
    }
    return mat;
  }
  mat.opacity = PREVIEW_OPACITY;
  // Only color-bearing materials can be tinted; base Material has no `color`.
  if (variant === "invalid" && mat instanceof MeshStandardMaterial) {
    mat.color.copy(new Color(getCssColorValue("destructive")));
  }
  return mat;
};

/** Ghost material per mesh of `source`, in the same traverse order so clones
 * can be re-attached by index. One clone per distinct source material, shared
 * across slots. */
export const buildGhostMaterials = (
  source: Object3D,
  variant: TowerModelVariant,
): GhostMaterials => {
  const result: GhostMaterials = [];
  const bySource = new Map<Material, Material>();
  const ghostOf = (original: Material): Material => {
    let ghost = bySource.get(original);
    if (!ghost) {
      ghost = makeGhostMaterial(original, variant);
      bySource.set(original, ghost);
    }
    return ghost;
  };
  source.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) {
      result.push(mesh.material.map(ghostOf));
    } else if (mesh.material) {
      result.push(ghostOf(mesh.material));
    }
  });
  return result;
};

// One ghost-material set per (type, variant), cached for the session: R3F never
// disposes a <primitive>'s children, so these are reused, not freed.
const previewMaterialsCache = new Map<string, GhostMaterials>();

const getPreviewMaterials = (
  source: Object3D,
  type: TowerType,
  variant: TowerModelVariant,
): GhostMaterials => {
  const key = `${type}|${variant}`;
  const cached = previewMaterialsCache.get(key);
  if (cached) return cached;
  const materials = buildGhostMaterials(source, variant);
  previewMaterialsCache.set(key, materials);
  return materials;
};

type TowerModelBaseProps = {
  type: TowerType;
  model: TowerModelSpec;
  size: number;
  variant?: TowerModelVariant;
  fallback: ReactNode;
  /** Called with the prepared group (and `null` on unmount); pass a stable
   * reference. */
  onModelReady?: (object: Object3D | null) => void;
  /** The planet radius for the analytical cloud shadow; absent (or non-positive)
   * leaves the model unshaded (the editor scene has no cloud shell). Only the
   * solid variant is shaded — the ghost variants swap in flat preview materials. */
  planetRadius?: number;
};

type TowerModelProps = TowerModelBaseProps & {
  /** Render through a three.js `LOD` (pre-baked or decimated levels, see
   * `src/render/graphics/lod.ts`). Only the solid variants take it. */
  lod?: boolean;
};

/** Renders a tower type's 3D model. Loading is delegated to `ModelLoader`;
 * `prepare` fits/recenters/grounds the base, and ghost variants re-point
 * materials. `type` keys the ghost-material cache. */
export const TowerModel: FC<TowerModelProps> = memo(
  ({
    type,
    model,
    size,
    variant = "solid",
    fallback,
    onModelReady,
    planetRadius,
    lod = false,
  }) => {
    const prepare = useCallback(
      (source: Object3D) => {
        const group = prepareTowerModel(source, size);
        if (variant !== "solid") {
          const materials = getPreviewMaterials(source, type, variant);
          // Re-attach by index, skipping non-meshes the same way
          // buildGhostMaterials did so indices stay aligned.
          let index = 0;
          group.traverse((obj) => {
            const mesh = obj as Mesh;
            if (!mesh.isMesh) return;
            if (Array.isArray(mesh.material) || mesh.material) {
              mesh.material = materials[index];
              index += 1;
            }
          });
        } else {
          // Only the solid variant casts the cloud shadow: the ghost variants
          // swap in flat preview materials and the HUD's previews never reach
          // here (they call `prepareTowerModel` directly).
          applyCloudShadowToObject(group, planetRadius);
        }
        return group;
      },
      [size, variant, type, planetRadius],
    );
    return (
      <ModelLoader
        url={model.url}
        node={model.node}
        lodVariants={model.lod}
        prepare={prepare}
        fallback={fallback}
        onObjectReady={onModelReady}
        lod={lod}
      />
    );
  }
);

TowerModel.displayName = "TowerModel";
