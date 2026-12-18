import { Color, MeshStandardMaterial, type Object3D } from "three";

import { getCssColorValue } from "../components/ui/lib/cssUtils";

/**
 * The planet's "energy" language: the cyan the living veins and the water's
 * deep-pool glow carry (`scene-water-emissive`). Every per-type emissive
 * accent (the tower cores, the enemy energy strips) is routed through this one
 * ramp when the unified-energy setting is on, so all the powered elements on
 * the board speak a single color instead of thirteen.
 *
 * The accents are baked into the GLB materials, which the `useGLTF` cache
 * shares across every instance of a model — so the unification recolors a
 * per-source-material *clone*, never the shared GLTF material. One clone per
 * source material, cached for the session (the same lifetime as the cached
 * GLTF), so toggling the setting back off simply re-points the meshes at the
 * untouched originals (the prepared model is rebuilt from the shared GLTF,
 * whose materials were never mutated) instead of leaking a fresh clone per
 * instance. The per-type body/diffuse hues are left untouched: they stay the
 * gameplay ID, only the glow is unified.
 */
let unifiedEnergyColor: Color | null = null;

const getUnifiedEnergyColor = (): Color => {
  if (!unifiedEnergyColor) {
    unifiedEnergyColor = new Color(getCssColorValue("scene-water-emissive"));
  }
  return unifiedEnergyColor;
};

// One unified-energy clone per source material, keyed by uuid (the same key
// the ghost-material cache uses). Survives the session, never disposed — the
// R3F `<primitive>` never disposes its children, and the cache is bounded by
// the number of distinct emissive-bearing GLB materials (a handful).
const unifiedMaterialCache = new Map<string, MeshStandardMaterial>();

const getUnifiedMaterial = (
  original: MeshStandardMaterial
): MeshStandardMaterial => {
  const key = original.uuid;
  let unified = unifiedMaterialCache.get(key);
  if (!unified) {
    unified = original.clone();
    unified.emissive.copy(getUnifiedEnergyColor());
    unifiedMaterialCache.set(key, unified);
  }
  return unified;
};

/**
 * True when `material` carries an emissive accent that the unification should
 * route through the planet's cyan ramp: a `MeshStandardMaterial` with a non-
 * black emissive, excluding the light materials (which carry their own `lc_*`
 * phase-glow extras — they are identity, not energy, so the phantom's phase
 * telegraph keeps its authored colors).
 */
const isEnergyAccent = (
  material: unknown
): material is MeshStandardMaterial =>
  material instanceof MeshStandardMaterial &&
  !(material.userData && "lc_phase_emissive" in material.userData) &&
  (material.emissive.r !== 0 ||
    material.emissive.g !== 0 ||
    material.emissive.b !== 0);

/**
 * Routes every emissive accent on `root` (a prepared model clone) through the
 * planet's cyan energy ramp by re-pointing each accent-bearing mesh slot at a
 * per-source-material unified clone — the shared GLTF materials are never
 * mutated. Materials with no emissive (the kit's graphite/armor/steel) and the
 * light materials are left as-is. Returns the number of meshes whose slots were
 * re-pointed, so callers can skip the pass when nothing matched.
 */
export const unifyEnergyAccents = (root: Object3D): number => {
  let remeshed = 0;
  root.traverse((obj) => {
    const mesh = obj as { isMesh?: boolean; material?: unknown };
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const remapped = materials.map((material) =>
      isEnergyAccent(material) ? getUnifiedMaterial(material) : material
    );
    // Only re-assign when at least one slot actually changed, so a model with
    // no accents keeps its exact material array (and identity).
    const changed = remapped.some((m, i) => m !== materials[i]);
    if (changed) {
      mesh.material = Array.isArray(mesh.material) ? remapped : remapped[0];
      remeshed += 1;
    }
  });
  return remeshed;
};