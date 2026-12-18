import { Color, MeshStandardMaterial, type Object3D } from "three";

import { getCssColorValue } from "../components/ui/lib/cssUtils";

/**
 * The planet's "energy" language: the cyan the living veins and the water's
 * deep-pool glow carry (`scene-water-emissive`). Every per-type emissive
 * accent (the tower cores, the enemy energy strips) is routed through this one
 * ramp when the unified-energy setting is on, so all the powered elements on
 * the board speak a single color instead of thirteen.
 *
 * The accents are baked into the GLB materials, so the unification is a
 * runtime recolor of the emissive-bearing materials on the prepared model
 * clone (the shared GLTF materials are never mutated — the clone only
 * references them). The per-type body/diffuse hues are left untouched: they
 * stay the gameplay ID, only the glow is unified.
 */
let unifiedEnergyColor: Color | null = null;

const getUnifiedEnergyColor = (): Color => {
  if (!unifiedEnergyColor) {
    unifiedEnergyColor = new Color(getCssColorValue("scene-water-emissive"));
  }
  return unifiedEnergyColor;
};

/**
 * Recolors every emissive-bearing material on `root` (a prepared model clone)
 * toward the planet's cyan energy ramp, in place. Materials with no emissive
 * (the kit's graphite/armor/steel) are left alone; the light materials (which
 * carry their own `lc_*` phase-glow extras) are skipped so the phantom's
 * phase telegraph keeps its authored colors. Returns the number of materials
 * recolored, so callers can skip the pass when nothing matched.
 */
export const unifyEnergyAccents = (root: Object3D): number => {
  const target = getUnifiedEnergyColor();
  let recolored = 0;
  root.traverse((obj) => {
    const mesh = obj as { isMesh?: boolean; material?: unknown };
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      // The light materials carry the phantom's phase-glow extras; they are
      // identity, not energy, so they stay.
      if (material.userData && "lc_phase_emissive" in material.userData) {
        continue;
      }
      if (
        material.emissive.r === 0 &&
        material.emissive.g === 0 &&
        material.emissive.b === 0
      ) {
        continue;
      }
      material.emissive.copy(target);
      recolored += 1;
    }
  });
  return recolored;
};