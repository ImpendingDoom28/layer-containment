// The cloud layer's shared weather field and its ANALYTICAL projection onto
// the planet's surfaces. The shell mesh (`PlanetClouds`) paints the visible
// clouds; the ground, tile, path AND model materials darken themselves under
// the same FBM field sampled along the key-light direction, so the cast shade
// is the cloud body's true footprint and never depends on the scene's shadow
// map — which matters because the shadow pass is auto-disabled under software
// (CPU) WebGL renderers (SwiftShader / llvmpipe), where a depth-material
// shadow would simply not exist.

import {
  Matrix4,
  MeshStandardMaterial,
  Vector2,
  Vector3,
  type Mesh,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from "three";

// The cloud layer's radius in planet-radius units (a thin shell just above the
// planet). The projection walks the light ray from a surface point out to this
// shell and samples the field where the ray crosses it.
export const CLOUD_SHELL_RADIUS_FACTOR = 1.03;

// Cloud tint: a soft cool white with a hint of the sky's cyan, so the layer
// reads as sunlit vapor against the dark regolith rather than a gray wash.
export const CLOUD_COLOR = "#e2ecef";

const CLOUD_COVERAGE = 0.07;
export const CLOUD_EDGE_WIDTH = 0.16;
const CLOUD_SHADOW_EDGE_WIDTH = 0.016;
export const CLOUD_MAX_ALPHA = 0.85;
const CLOUD_NOISE_SCALE = 14;

// Rotate the weather around the planet's local Z axis so cloud banks travel
// across the board at the north pole. The board spans about 0.05 radians.
export const CLOUD_DRIFT_SPEED = 0.004;
// Start just upwind of a cloud bank so the board gets shade early in a run.
export const CLOUD_DRIFT_START = 0.27;

// Peak loss of direct light. Scenes without the shell leave the strength
// uniform at zero, skipping the weather sample.
export const CLOUD_SHADOW_STRENGTH = 0.8;

// The camera-proximity fade: the game camera sits at most ~20 units above the
// board (CAMERA_ZOOM_MAX_HEIGHT 15 plus its 45° offset), and the cloud shell's
// top is ~12 units above the deck — from the game camera the shell is only a
// few units overhead, so its white veil hazes the play area. Fade the VISIBLE
// layer out by the camera's distance from the shell top (full above the fade-in
// distance, gone below the fade-out distance; the menu's title pose orbits ~385
// units above the pole, so it keeps the full cloud layer). The analytical shade
// is a board-frame effect and does NOT read this uniform, so the board plays
// under clear air with drifting cloud shade on the ground.
export const CLOUD_VIEW_FADE_OUT_DISTANCE = 12;
export const CLOUD_VIEW_FADE_IN_DISTANCE = 32;

// Shared 3D FBM field: value noise on the unit direction (no azimuth/elevation
// projection, so there is no pole singularity — the radial streak an equirect
// field shows at the title pose). 4 octaves, one more than the terrain's 3, so
// the cloud shapes carry finer detail than the ground. Inlined into the shell's
// shader AND the ground/tile/path projection, so the clouds and their shade
// stay in phase.
const CLOUD_NOISE_GLSL = /* glsl */ `
float cloudHash3( vec3 p ) {
  return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453123 );
}
float cloudValueNoise3( vec3 p ) {
  vec3 i = floor( p );
  vec3 f = fract( p );
  vec3 u = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix(
      mix( cloudHash3( i ), cloudHash3( i + vec3( 1.0, 0.0, 0.0 ) ), u.x ),
      mix( cloudHash3( i + vec3( 0.0, 1.0, 0.0 ) ), cloudHash3( i + vec3( 1.0, 1.0, 0.0 ) ), u.x ),
      u.y
    ),
    mix(
      mix( cloudHash3( i + vec3( 0.0, 0.0, 1.0 ) ), cloudHash3( i + vec3( 1.0, 0.0, 1.0 ) ), u.x ),
      mix( cloudHash3( i + vec3( 0.0, 1.0, 1.0 ) ), cloudHash3( i + vec3( 1.0, 1.0, 1.0 ) ), u.x ),
      u.y
    ),
    u.z
  ) - 0.5;
}
float cloudFbm3( vec3 p ) {
  float v = 0.0;
  float a = 0.5;
  for ( int i = 0; i < 4; i++ ) {
    v += a * cloudValueNoise3( p );
    p = p * 2.13 + 11.7;
    a *= 0.5;
  }
  return v;
}
`;

// The shell and its shadows share the weather field and coverage threshold.
// Each uses its own edge width in the density curve.
export const CLOUD_FIELD_GLSL = /* glsl */ `
uniform float uCloudNoiseScale;
uniform float uCloudCoverage;
uniform float uCloudEdgeWidth;
uniform vec2 uCloudDriftRotation;

${CLOUD_NOISE_GLSL}

vec3 cloudWeatherPosition( vec3 shellPos ) {
  float c = uCloudDriftRotation.x;
  float s = uCloudDriftRotation.y;
  vec2 weatherXY = mat2( c, -s, s, c ) * shellPos.xy;
  return vec3( weatherXY, shellPos.z );
}

float cloudDensityAt( vec3 shellPos ) {
  vec3 samplePos = cloudWeatherPosition( normalize( shellPos ) ) * uCloudNoiseScale;
  return smoothstep( uCloudCoverage, uCloudCoverage + uCloudEdgeWidth, cloudFbm3( samplePos ) );
}
`;

export const cloudFieldUniforms = {
  uCloudCoverage: { value: CLOUD_COVERAGE },
  uCloudNoiseScale: { value: CLOUD_NOISE_SCALE },
  uCloudDriftRotation: {
    value: new Vector2(Math.cos(CLOUD_DRIFT_START), Math.sin(CLOUD_DRIFT_START)),
  },
};

export const cloudShadowUniforms = {
  ...cloudFieldUniforms,
  uCloudEdgeWidth: { value: CLOUD_SHADOW_EDGE_WIDTH },
  uCloudShellRadius: { value: 0 },
  uCloudShadowStrength: { value: 0 },
  uCloudWorldToLocal: { value: new Matrix4() },
  uCloudLightDir: { value: new Vector3() },
};

export const configureCloudShadowUniforms = (planetRadius: number): void => {
  cloudShadowUniforms.uCloudShellRadius.value =
    planetRadius * CLOUD_SHELL_RADIUS_FACTOR;
};

export const CLOUD_SHADOW_DECL_GLSL = /* glsl */ `
varying vec3 vCloudLocalPos;
uniform float uCloudShellRadius;
uniform float uCloudShadowStrength;
uniform vec3 uCloudLightDir;

${CLOUD_FIELD_GLSL}
`;

// Trace toward the key light and sample the first forward hit on the shell.
export const CLOUD_SHADOW_PROJECTION_GLSL = /* glsl */ `
float cloudShade = 0.0;
if ( uCloudShadowStrength > 0.0 ) {
  float qDotLight = dot( vCloudLocalPos, uCloudLightDir );
  float discriminant = qDotLight * qDotLight + uCloudShellRadius * uCloudShellRadius - dot( vCloudLocalPos, vCloudLocalPos );
  if ( discriminant >= 0.0 ) {
    float root = sqrt( discriminant );
    float nearHit = -qDotLight - root;
    float hit = nearHit > 0.0 ? nearHit : -qDotLight + root;
    if ( hit > 0.0 ) {
      vec3 shellHit = vCloudLocalPos + uCloudLightDir * hit;
      cloudShade = cloudDensityAt( shellHit ) * uCloudShadowStrength;
    }
  }
}
`;

export const bindCloudShadow = (
  shader: WebGLProgramParametersWithUniforms
): void => {
  Object.assign(shader.uniforms, cloudShadowUniforms);

  // Use the rendered position, including batched and instanced transforms,
  // so the projection stays continuous across meshes.
  shader.vertexShader = shader.vertexShader.replace(
    "#include <common>",
    `#include <common>
uniform mat4 uCloudWorldToLocal;
varying vec3 vCloudLocalPos;`
  );
  shader.vertexShader = shader.vertexShader.replace(
    "#include <project_vertex>",
    `#include <project_vertex>
vec4 cloudVertex = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  cloudVertex = batchingMatrix * cloudVertex;
#endif
#ifdef USE_INSTANCING
  cloudVertex = instanceMatrix * cloudVertex;
#endif
vCloudLocalPos = ( uCloudWorldToLocal * ( modelMatrix * cloudVertex ) ).xyz;`
  );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <common>",
    `#include <common>
${CLOUD_SHADOW_DECL_GLSL}`
  );
  // Tinting albedo also darkens a metal's reflectance. Apply the footprint
  // after lighting instead. A cloud blocks the sun more than the surrounding
  // sky and ground, so broad fill and reflected highlights survive in shade.
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_fragment_end>",
    `#include <lights_fragment_end>
reflectedLight.directDiffuse *= 1.0 - cloudShade;
reflectedLight.directSpecular *= 1.0 - cloudShade;
reflectedLight.indirectDiffuse *= 1.0 - 0.4 * cloudShade;
reflectedLight.indirectSpecular *= 1.0 - 0.2 * cloudShade;`
  );
};

// Idempotency guard for the model injection: a `WeakSet` of the exact material
// instances this module has already wrapped. It must NOT be a `userData` flag —
// three's `Material.copy` clones `userData` through JSON (verified in the r183
// source), so a clone would inherit the flag while `copy` drops
// `onBeforeCompile` (also verified), marking a material that has no injection.
// The `WeakSet` keys on object identity, so it never lies.
const shadowedMaterials = new WeakSet<MeshStandardMaterial>();

/**
 * Wraps a model material to receive the same projected cloud shadow as the
 * terrain materials.
 *
 * The caller is responsible for handing in a material this module OWNS (a
 * per-instance clone): the shared GLTF parse must never be mutated, or every
 * other consumer of that URL — the HUD's model previews, the enemy spawn/phase
 * clones — would be shaded too. `applyCloudShadowToObject` clones before
 * calling this.
 */
const injectCloudShadow = (material: MeshStandardMaterial): void => {
  if (shadowedMaterials.has(material)) return;
  shadowedMaterials.add(material);

  const original = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    original(shader, renderer);
    bindCloudShadow(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
${CLOUD_SHADOW_PROJECTION_GLSL}`
    );
  };
  // One program for every cloud-shadowed model: the GLSL is identical across
  // instances (only the shared uniform objects differ, and those are bound by
  // reference), so a constant cache key keeps the scene on a single compile.
  material.customProgramCacheKey = () => "cloud_shadow_model";
};

/**
 * Casts the analytical cloud shadow on every `MeshStandardMaterial` in a model
 * subtree (towers, buildings, enemies, the player base). Each material is
 * cloned per-instance before being wrapped, so the shared GLTF parse — and the
 * HUD previews / transient effect clones that reference it — are never shaded.
 * The clones still share one compiled program via the constant cache key.
 *
 * No-op when `planetRadius` is absent or non-positive (the editor scene has no
 * cloud shell); the strength uniform stays 0 there and the projection's
 * uniform branch skips the FBM regardless.
 */
export const applyCloudShadowToObject = (
  object: Object3D,
  planetRadius?: number
): void => {
  if (planetRadius == null || planetRadius <= 0) return;
  configureCloudShadowUniforms(planetRadius);
  object.traverse((child) => {
    if (!(child as Partial<Mesh>).isMesh) return;
    const mesh = child as Mesh;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const remapped = materials.map((material) => {
      if (!(material instanceof MeshStandardMaterial)) return material;
      const clone = material.clone();
      injectCloudShadow(clone);
      return clone;
    });
    mesh.material = Array.isArray(mesh.material) ? remapped : remapped[0];
  });
};

/**
 * Re-applies the cloud shadow after an idle rig has cloned a model's materials
 * (`towerIdleRig` / `buildingIdleRig` re-point the meshes at per-entity
 * clones, and three's `Material.copy` drops `onBeforeCompile`, so a clone of a
 * shadowed material loses the injection). Idempotent: it skips materials this
 * module already owns.
 */
export const restoreCloudShadowOnClones = (
  object: Object3D,
  planetRadius: number
): void => {
  if (planetRadius <= 0) return;
  object.traverse((child) => {
    if (!(child as Partial<Mesh>).isMesh) return;
    const mesh = child as Mesh;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const remapped = materials.map((material) => {
      if (!(material instanceof MeshStandardMaterial)) return material;
      if (shadowedMaterials.has(material)) return material;
      injectCloudShadow(material);
      return material;
    });
    mesh.material = Array.isArray(mesh.material) ? remapped : remapped[0];
  });
};
