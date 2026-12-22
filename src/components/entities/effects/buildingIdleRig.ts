import { MeshStandardMaterial, type Mesh, type Object3D } from "three";

import type { Building as BuildingInstance } from "../../../core/types/game";

// Amplitude is deliberately smaller than the towers' (0.15 vs 0.25): buildings are
// background scenery, so their accents shimmer rather than pulse.
const BREATH_AMPLITUDE = 0.15;
const BREATH_SPEED = 0.7;

// Ids hashed by the golden angle, so neighbouring buildings sit at well-separated phases.
const phaseForBuilding = (buildingId: number): number =>
  (buildingId * 2.399963229728653) % (Math.PI * 2);

type IdleEmissive = {
  material: MeshStandardMaterial;
  /** The rest emissive intensity the breathing oscillates around. */
  base: number;
};

// Tiny (±0.02 in linear space) deterministic per-channel offset so buildings of the
// same kit model don't read as exact duplicates. Only affects per-building clones.
const COLOR_OFFSET_MAX = 0.02;
const tintForBuilding = (buildingId: number): [number, number, number] => {
  // Incommensurate multipliers so no two channels move together; the `- 1` recentres
  // the [0, 2) modulo result so the tint is symmetric.
  const h1 = ((buildingId * 2.399963229728653) % (Math.PI * 2)) / Math.PI - 1;
  const h2 = ((buildingId * 1.618033988749895) % (Math.PI * 2)) / Math.PI - 1;
  const h3 = ((buildingId * 1.4142135623730951) % (Math.PI * 2)) / Math.PI - 1;
  return [h1 * COLOR_OFFSET_MAX, h2 * COLOR_OFFSET_MAX, h3 * COLOR_OFFSET_MAX];
};

export type BuildingIdleRig = {
  /** Per-building clones of the model's standard materials. */
  emissives: IdleEmissive[];
  /** Every clone, disposed together on unregister. */
  clones: MeshStandardMaterial[];
  phase: number;
};

// Keyed by building id; iterated by one shared `useFrame` driver.
const idleRigs = new Map<number, BuildingIdleRig>();

export const getBuildingIdleRigs = (): ReadonlyMap<number, BuildingIdleRig> =>
  idleRigs;

/**
 * Clones the model's standard materials so each building can breathe on its own
 * phase and carry its own tint without touching the GLTF materials shared by every
 * building of a shape. Only emissive-bearing clones join the breathing list. The
 * clones share the compiled shader program with the originals, so the cost is one
 * material instance per building, not one shader compile.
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

/** Registers a placed building for idle animation; the callback disposes its clones. */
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

/** Advances one building's idle breathing; `reducedMotion` holds the rest intensity. */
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
