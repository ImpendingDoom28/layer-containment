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

// A slight per-building tint of the model's base colours, so neighbouring
// buildings of the same kit model do not read as exact duplicates. The offset
// is a deterministic per-channel value (golden-angle hashes of the building
// id), tiny (±0.02 in linear space), so buildings shift colour a touch
// without any drifting grey. It only ever affects buildings that carry a
// per-building material clone, never the shared GLTF materials.
const COLOR_OFFSET_MAX = 0.02;
const tintForBuilding = (buildingId: number): [number, number, number] => {
  // Golden-angle hashes into [-1, 1], scaled to the amplitude; the three
  // channels use incommensurate multipliers so no two channels move together.
  // The `- 1` recentres the [0, 2) modulo result so the tint is symmetric.
  const h1 = ((buildingId * 2.399963229728653) % (Math.PI * 2)) / Math.PI - 1;
  const h2 = ((buildingId * 1.618033988749895) % (Math.PI * 2)) / Math.PI - 1;
  const h3 = ((buildingId * 1.4142135623730951) % (Math.PI * 2)) / Math.PI - 1;
  return [h1 * COLOR_OFFSET_MAX, h2 * COLOR_OFFSET_MAX, h3 * COLOR_OFFSET_MAX];
};

export type BuildingIdleRig = {
  /** Per-building clones of the model's standard materials. */
  emissives: IdleEmissive[];
  /** Every per-building material clone, disposed together on unregister. */
  clones: MeshStandardMaterial[];
  phase: number;
};

// The live idle rigs, keyed by building id. Buildings register on model load
// and unregister on unmount; the shared `BuildingIdleAnimation` driver
// iterates this map from a single `useFrame`.
const idleRigs = new Map<number, BuildingIdleRig>();

export const getBuildingIdleRigs = (): ReadonlyMap<number, BuildingIdleRig> =>
  idleRigs;

/**
 * Clones the model's standard materials so each placed building can breathe on
 * its own phase and carry its own slight colour tint without touching the GLTF
 * materials shared by every building of a shape. Only emissive-bearing
 * materials join the breathing list; the clones of the non-emissive body
 * materials are still swapped in (and disposed) but stay static. The clones
 * share the compiled shader program with the originals, so the cost is one
 * material instance per building, not one shader compile. (Same pattern as the
 * tower idle rig.)
 */
const cloneStandardMaterials = (
  root: Object3D,
  tint: [number, number, number]
): { emissives: IdleEmissive[]; clones: MeshStandardMaterial[] } => {
  const clones = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const remapped = materials.map((material) => {
      if (!(material instanceof MeshStandardMaterial)) {
        return material;
      }
      let clone = clones.get(material);
      if (!clone) {
        clone = material.clone();
        clone.color.setRGB(
          Math.max(0, clone.color.r + tint[0]),
          Math.max(0, clone.color.g + tint[1]),
          Math.max(0, clone.color.b + tint[2])
        );
        clones.set(material, clone);
      }
      return clone;
    });
    mesh.material = Array.isArray(mesh.material) ? remapped : remapped[0];
  });
  const emissives = [...clones.values()]
    .filter(
      (material) =>
        material.emissive.r !== 0 ||
        material.emissive.g !== 0 ||
        material.emissive.b !== 0
    )
    .map((material) => ({
      material,
      base: material.emissiveIntensity,
    }));
  return { emissives, clones: [...clones.values()] };
};

/**
 * Registers a placed building for idle animation and returns the unregister
 * callback (which also disposes the per-building material clones).
 */
export const registerBuildingIdleAnimation = (
  building: BuildingInstance,
  modelGroup: Object3D
): (() => void) => {
  unregisterBuildingIdleAnimation(building.id);
  const { emissives, clones } = cloneStandardMaterials(
    modelGroup,
    tintForBuilding(building.id)
  );
  const rig: BuildingIdleRig = {
    emissives,
    clones,
    phase: phaseForBuilding(building.id),
  };
  idleRigs.set(building.id, rig);
  return () => unregisterBuildingIdleAnimation(building.id);
};

export const unregisterBuildingIdleAnimation = (buildingId: number): void => {
  const rig = idleRigs.get(buildingId);
  if (!rig) return;
  idleRigs.delete(buildingId);
  for (const material of rig.clones) {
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
