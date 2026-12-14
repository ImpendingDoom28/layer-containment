import { MeshStandardMaterial, type Mesh, type Object3D } from "three";

import type { Building as BuildingInstance } from "../../../core/types/game";

// Idle motion tuning. A single slow sine on the pause-aware simulation clock
// with a per-building phase offset, so the board reads as inhabited without
// any two buildings breathing in lockstep, and freezes with the world on
// pause / time dilation. The amplitude is deliberately smaller than the
// towers' (0.15 vs 0.25): buildings are background scenery, so their accents
// should shimmer, not pulse.
const BREATH_AMPLITUDE = 0.15;
const BREATH_SPEED = 0.7;

// Per-building phase offset: building ids hashed by the golden angle, so
// neighbouring buildings (consecutive ids) sit at well-separated phases.
const phaseForBuilding = (buildingId: number): number =>
  (buildingId * 2.399963229728653) % (Math.PI * 2);

type IdleEmissive = {
  material: MeshStandardMaterial;
  /** The material's rest emissive intensity the breathing oscillates around. */
  base: number;
};

export type BuildingIdleRig = {
  /** Per-building clones of the model's emissive materials. */
  emissives: IdleEmissive[];
  phase: number;
};

// The live idle rigs, keyed by building id. Buildings register on model load
// and unregister on unmount; the shared `BuildingIdleAnimation` driver
// iterates this map from a single `useFrame`.
const idleRigs = new Map<number, BuildingIdleRig>();

export const getBuildingIdleRigs = (): ReadonlyMap<number, BuildingIdleRig> =>
  idleRigs;

/**
 * Clones the model's emissive-bearing materials so each placed building
 * breathes on its own phase without touching the GLTF materials shared by
 * every building of a shape. The clones share the compiled shader program
 * with the originals, so the cost is one material instance per building, not
 * one shader compile. (Same pattern as the tower idle rig.)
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
  }));
};

/**
 * Registers a placed building for idle animation and returns the unregister
 * callback (which also disposes the per-building emissive material clones).
 */
export const registerBuildingIdleAnimation = (
  building: BuildingInstance,
  modelGroup: Object3D
): (() => void) => {
  unregisterBuildingIdleAnimation(building.id);
  const rig: BuildingIdleRig = {
    emissives: cloneEmissiveMaterials(modelGroup),
    phase: phaseForBuilding(building.id),
  };
  idleRigs.set(building.id, rig);
  return () => unregisterBuildingIdleAnimation(building.id);
};

export const unregisterBuildingIdleAnimation = (buildingId: number): void => {
  const rig = idleRigs.get(buildingId);
  if (!rig) return;
  idleRigs.delete(buildingId);
  for (const { material, base } of rig.emissives) {
    material.emissiveIntensity = base;
    material.dispose();
  }
};

/**
 * Advances one building's idle breathing to `simTime` (the pause-aware
 * simulation clock, so a frozen clock freezes the motion mid-pose).
 * `reducedMotion` holds the rest intensity instead of animating.
 */
export const updateBuildingIdleRig = (
  rig: BuildingIdleRig,
  simTime: number,
  reducedMotion: boolean
): void => {
  if (reducedMotion) {
    for (const { material, base } of rig.emissives) {
      material.emissiveIntensity = base;
    }
    return;
  }
  const breath =
    1 + BREATH_AMPLITUDE * Math.sin(BREATH_SPEED * simTime + rig.phase);
  for (const { material, base } of rig.emissives) {
    material.emissiveIntensity = base * breath;
  }
};