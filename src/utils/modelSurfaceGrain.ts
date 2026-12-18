import { MeshStandardMaterial, type Object3D } from "three";

import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

/**
 * The shared surface treatment for the kit models (towers, enemies, buildings):
 * the same regolith grain the terrain tiles carry, sampled in world-space XZ,
 * so a tower's armor reads as weathered stone sitting *on* the planet rather
 * than a smooth object floating above it. The field is the one exported noise
 * (`TERRAIN_NOISE_GLSL`), the same one the tile tops and the ground sphere
 * sample, so the grain is continuous across the whole surface — a model's
 * armor and the tile it stands on share one noise, with no per-model
 * patchwork.
 *
 * The treatment is deliberately subtle: a low-amplitude colour mottle and a
 * slight roughness break-up, plus a faint normal tilt so the grain catches the
 * directional light. It is applied to a *clone* of each material (the GLTF's
 * materials are shared by every instance of a model and must never be mutated),
 * and all clones share one compiled program via `customProgramCacheKey`, so the
 * cost is one extra material instance per model, not one shader compile.
 *
 * three.js's `Material.clone()` does **not** carry `onBeforeCompile` /
 * `customProgramCacheKey` over to the copy, so a material cloned *after* the
 * grain was applied (the enemy spawn-in / phase fades clone the body's
 * materials for per-instance opacity) would silently lose the grain. To keep it
 * continuous, the grain is flagged on the material's `userData` (which three
 * *does* copy, via JSON) and `reattachGrain` re-injects the shader in place on
 * any cloned material that carries the flag.
 */
const GRAIN_CACHE_KEY = "model_surface_grain";
const GRAIN_FLAG = "lc_surface_grain";

const injectGrainShader = (material: MeshStandardMaterial): void => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vGrainWorldPos;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
vGrainWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vGrainWorldPos;
${TERRAIN_NOISE_GLSL}`
    );
    // Colour: a low-amplitude mottle so the armor isn't a flat slab. The
    // amplitude is small — this is a hint of weathering, not a repaint.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
{
	float grain = terrainFbm( vGrainWorldPos.xz * 5.0 );
	diffuseColor.rgb *= 0.9 + 0.2 * ( 0.5 + grain );
}`
    );
    // Roughness: break up the specular so the armor doesn't read as a single
    // smooth sheet.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
{
	float rGrain = terrainFbm( vGrainWorldPos.xz * 5.0 );
	roughnessFactor *= 0.9 + 0.2 * ( 0.5 + rGrain );
}`
    );
    // Bump: tilt the fragment normal against the grain's analytic gradient so
    // the directional light rakes across it. The strength is small — a whisper
    // of relief, not a displacement.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
{
	vec3 grainWorldGrad = terrainFbmGradient( vGrainWorldPos.xz * 5.0 ) * 5.0;
	vec3 grainViewGrad = ( viewMatrix * vec4( grainWorldGrad, 0.0 ) ).xyz;
	normal = normalize( normal - 0.12 * grainViewGrad );
}`
    );
  };
  material.customProgramCacheKey = () => GRAIN_CACHE_KEY;
};

const applyGrain = (material: MeshStandardMaterial): MeshStandardMaterial => {
  const mat = material.clone();
  mat.userData[GRAIN_FLAG] = true;
  injectGrainShader(mat);
  return mat;
};

// One grain clone per source material, keyed by uuid, cached for the session
// (the same lifetime as the cached GLTF). The clone carries the grain shader,
// so re-using it across instances means the shader compiles once and every
// model of a type shares the same weathered look — and toggling a setting that
// rebuilds the model re-points at the same clone instead of leaking a fresh one
// per instance. Survives the session, never disposed (the R3F `<primitive>`
// never disposes its children); bounded by the number of distinct non-emissive
// GLB materials (a handful).
const grainMaterialCache = new Map<string, MeshStandardMaterial>();

const getGrainMaterial = (
  original: MeshStandardMaterial
): MeshStandardMaterial => {
  const key = original.uuid;
  let grain = grainMaterialCache.get(key);
  if (!grain) {
    grain = applyGrain(original);
    grainMaterialCache.set(key, grain);
  }
  return grain;
};

/**
 * Re-injects the grain shader onto a material that was cloned *after* the grain
 * was applied (the enemy spawn-in / phase fades clone the body's materials for
 * per-instance opacity, and three.js's `Material.clone()` drops the shader).
 * The grain is flagged on `userData` — which three *does* copy — so this is a
 * cheap in-place re-attach that keeps the weathered look continuous across the
 * fade. No-op for materials that never carried grain, so it is safe to call on
 * every cloned slot.
 */
export const reattachGrain = (material: MeshStandardMaterial): void => {
  if (material.userData && material.userData[GRAIN_FLAG] === true) {
    injectGrainShader(material);
  }
};

/**
 * Applies the shared regolith grain to every mesh on `root` (a prepared model
 * clone). Each material is re-pointed at a per-source-material grain clone
 * (cached for the session), so the GLTF's shared materials are never mutated —
 * the clone only takes a reference to the (cached) grain material. Emissive-
 * bearing materials (the per-type "energy" accents) are skipped: the grain is
 * for the physical armor, and the energy strips must stay clean so the palette
 * discipline reads clearly. Returns the number of distinct source materials
 * treated, so callers can skip the pass when nothing matched.
 */
export const applyModelSurfaceGrain = (root: Object3D): number => {
  const treated = new Set<string>();
  root.traverse((obj) => {
    const mesh = obj as { isMesh?: boolean; material?: unknown };
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const remapped = materials.map((material) => {
      if (!(material instanceof MeshStandardMaterial)) return material;
      // Skip the energy accents: they are glow, not armor.
      if (
        material.emissive.r !== 0 ||
        material.emissive.g !== 0 ||
        material.emissive.b !== 0
      ) {
        return material;
      }
      treated.add(material.uuid);
      return getGrainMaterial(material);
    });
    mesh.material = Array.isArray(mesh.material) ? remapped : remapped[0];
  });
  return treated.size;
};