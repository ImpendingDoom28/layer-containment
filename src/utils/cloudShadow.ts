// The cloud layer's shared weather field and its ANALYTICAL projection onto
// the planet's surfaces. The shell mesh (`PlanetClouds`) paints the visible
// clouds; the ground, tile, path AND model materials darken themselves under
// the same FBM field sampled along the key-light direction, so the cast shade
// is the cloud body's true footprint and never depends on the scene's shadow
// map — which matters because the shadow pass is auto-disabled under software
// (CPU) WebGL renderers (SwiftShader / llvmpipe), where a depth-material
// shadow would simply not exist.

import { MeshStandardMaterial, type Mesh, type Object3D } from "three";

// The cloud layer's radius in planet-radius units (a thin shell just above the
// planet). The projection walks the light ray from a surface point out to this
// shell and samples the field where the ray crosses it.
export const CLOUD_SHELL_RADIUS_FACTOR = 1.03;

// Cloud tint: a soft cool white with a hint of the sky's cyan, so the layer
// reads as sunlit vapor against the dark regolith rather than a gray wash.
export const CLOUD_COLOR = "#e2ecef";

// Coverage knobs, in noise-field units. The field is a 4-octave FBM in
// [-0.5, 0.5]; `uCloudCoverage` shifts it up (higher = fewer, thinner clouds)
// and the shell's own `uSharpness` knob hardens the visible layer's edges
// (`CLOUD_SHARPNESS`). The analytical projection uses a fixed smoothstep
// window instead (see `cloudShadowProjection`), so it carries no sharpness
// uniform.
// The coverage sits high enough that the planet carries distinct weather
// systems with clear ground between them — not a near-opaque overcast — so the
// board reads through the gaps and the shade falls in patches, not a uniform
// wash.
export const CLOUD_COVERAGE = 0.07;
export const CLOUD_SHARPNESS = 1.35;
export const CLOUD_MAX_ALPHA = 0.85;

// The field is sampled on the fragment's local direction scaled by this. The
// board spans ~0.025 rad of the sphere, so ~14 keeps a few big weather systems
// across the disc (readable from the title pose) without speckle.
export const CLOUD_NOISE_SCALE = 14.0;

// Drift speed in noise-field units per second: the sample point slides along
// the field's X axis, so the clouds crawl across the planet instead of moving
// rigidly with it. Slow by design — a weather system takes minutes to cross
// the board, the weather reads as ambient life, not a ticker.
export const CLOUD_DRIFT_SPEED = 0.05;

// The shade's peak darkness: the fragment's diffuse color is scaled toward
// black by `density × uCloudShadowStrength`, so a dense cloud body drops a
// cartoonishly dark, cloud-shaped patch on the board (deliberately bold — the
// shade must read at a glance, not be a subtle wash). The uniform doubles as
// the on/off gate (scenes without a cloud shell leave it at 0 — the projection
// then multiplies by 1 and the surface is untouched).
export const CLOUD_SHADOW_STRENGTH = 0.8;

// The shade's own noise scale. The visible layer's scale (~14) puts ~20 weather
// systems across the 20-unit board, so at the default camera the deck spans
// well under one cell and the cast shade reads as a flat smear with no shape —
// invisible as "cloud shadows". The projection samples at this higher scale
// instead: one to two bold systems span the board, so the shade lands as
// distinct dark patches in the CLOUD's shape. The two scales never share a
// view (the visible layer fades out at the game camera), so the shells and the
// board never visibly disagree; only the shared drift keeps them in phase.
export const CLOUD_SHADOW_NOISE_SCALE = 4.5;

// The rim fade: cloud alpha dissolves as the fragment's surface normal turns
// edge-on to the camera (the shell's silhouette), so the limb reads as a soft
// cloud rim melting into the atmosphere instead of a hard 96-gon ring.
export const RIM_FADE_START = 0.0;
export const RIM_FADE_END = 0.22;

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
export const CLOUD_NOISE_GLSL = /* glsl */ `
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

// The field coordinate: the fragment's local direction (the shell is centered
// on the planet, so the local position normalized IS the direction from the
// planet's center) scaled into the noise, with the drift sliding the sample
// along X. Every consumer (the shell's visible layer, the projection) reads
// the same shared uniform objects, so the fields never drift apart.
export const CLOUD_FIELD_GLSL = /* glsl */ `
uniform float uNoiseScale;
uniform float uDrift;

float cloudDensityAt( vec3 localDir ) {
  return cloudFbm3( localDir * uNoiseScale + vec3( uDrift, 0.0, 0.0 ) );
}
`;

// The projection's fragment preamble: the shared field plus the uniform set
// the projection needs. One module-level declaration set, inlined into every
// consumer's `#include <common>` so the GLSL stays identical everywhere.
export const CLOUD_SHADOW_DECL_GLSL = /* glsl */ `
uniform float uCloudCoverage;
uniform float uCloudNoiseScale;
uniform float uCloudDrift;
uniform float uCloudShellRadius;
uniform float uPlanetRadius;
uniform float uCloudShadowStrength;

${CLOUD_NOISE_GLSL}
${CLOUD_FIELD_GLSL}
`;

// The projection's fragment body, appended after `#include <color_fragment>`.
// It walks the fragment's surface point (`vSurfacePos`, the mesh's own object
// position — the planet frame) along the key-light direction out to the cloud
// shell, samples the shared weather field where the ray crosses the shell, and
// darkens the diffuse color by the cloud density there. The walk is a
// closed-form sphere intersection (no shadow map, no depth pass): the ray
// starts at `q = p - center` and exits the shell (radius `R × factor`) at
// `t = -(q·L) + sqrt((q·L)² + (R·factor)² - |q|²)`. The board frame is the
// planet frame translated by the pole offset, so the tile/path board-frame
// positions carry the same field the ground sphere samples.
// The projection body, parameterised by the varying that carries the surface
// point and by the planet center IN THAT FRAME. The frames differ per mesh:
// the ground sphere's object space is planet-centered (the mesh carries the
// pole offset, so `transformed` is already centered on the planet), while the
// tile's varying is the slab's LOCAL position (the mesh carries the world
// pose, so its center is `+(R + epsilon)` up) and the path's varying is baked
// in the world frame (center `-(R + epsilon)` down). Getting the center wrong
// flips the ray-sphere walk (the discriminant goes negative and the sample
// lands on the mirrored point), so each consumer passes its own center
// expression. The whole walk is wrapped in a uniform branch on the strength:
// scenes without a cloud shell keep the strength at 0 and the fragment skips
// the FBM entirely (a dynamic branch on a uniform is cheap — no divergence, no
// per-pixel cost).
export const cloudShadowProjection = (
  surfaceVarying: string,
  centerGLSL: string
): string => `
if ( uCloudShadowStrength > 0.0 ) {
	vec3 cloudCenter = ${centerGLSL};
	vec3 cloudSurface = ${surfaceVarying} - cloudCenter;
	vec3 cloudLightDir = normalize( vec3( 10.0, 16.0, 6.0 ) );
	float cloudQDotL = dot( cloudSurface, cloudLightDir );
	float cloudDiscriminant = cloudQDotL * cloudQDotL + uCloudShellRadius * uCloudShellRadius - dot( cloudSurface, cloudSurface );
	float cloudExitT = -cloudQDotL + sqrt( max( cloudDiscriminant, 0.0 ) );
	vec3 cloudSampleDir = normalize( cloudSurface + cloudLightDir * cloudExitT );
	// Crisp edges, not a soft gradient: the smoothstep window is a few
	// percent of the field's range, so the shade reads as a bold black
	// silhouette of the cloud body (cartoonish by design) instead of a haze.
	float cloudDensity = smoothstep( uCloudCoverage, uCloudCoverage + 0.06, cloudFbm3( cloudSampleDir * uCloudNoiseScale + vec3( uCloudDrift, 0.0, 0.0 ) ) );
	diffuseColor.rgb *= 1.0 - cloudDensity * uCloudShadowStrength;
}
`;

// The projection's uniform objects are module singletons: the shell's frame
// loop writes the drift and the board-size scalars ONCE per mount, and every
// consumer material reads the SAME objects by reference — no per-material
// copies that could drift apart, and the scene-wide program cache keys stay
// constant. `configureCloudShadowUniforms` (re)sets the per-board scalars.
export type CloudShadowUniform = { value: number };

export const cloudShadowUniforms = {
  uCloudCoverage: { value: CLOUD_COVERAGE } satisfies CloudShadowUniform,
  uCloudNoiseScale: { value: CLOUD_SHADOW_NOISE_SCALE } satisfies CloudShadowUniform,
  uCloudDrift: { value: 0 } satisfies CloudShadowUniform,
  uCloudShellRadius: { value: 0 } satisfies CloudShadowUniform,
  uPlanetRadius: { value: 0 } satisfies CloudShadowUniform,
  uCloudShadowStrength: { value: 0 } satisfies CloudShadowUniform,
};

// Writes the board-size scalars into the shared objects. Called by the shell
// (which knows the planet radius) and, defensively, by the material factories
// (whose `planetRadius` param may be stale relative to the last mount). The
// strength is written by the shell's mount effect (on/off gate), not here —
// the material factories only feed the geometry scalars.
export const configureCloudShadowUniforms = (planetRadius: number): void => {
  cloudShadowUniforms.uCloudShellRadius.value =
    planetRadius * CLOUD_SHELL_RADIUS_FACTOR;
  cloudShadowUniforms.uPlanetRadius.value = planetRadius;
};

// Idempotency guard for the model injection: a `WeakSet` of the exact material
// instances this module has already wrapped. It must NOT be a `userData` flag —
// three's `Material.copy` clones `userData` through JSON (verified in the r183
// source), so a clone would inherit the flag while `copy` drops
// `onBeforeCompile` (also verified), marking a material that has no injection.
// The `WeakSet` keys on object identity, so it never lies.
const shadowedMaterials = new WeakSet<MeshStandardMaterial>();

// The model projection's planet center. A model's varying is its true world
// position (`modelMatrix * transformed`), and in the board frame the planet
// center sits at `(0, -(R + epsilon), 0)` (see `planetSurfaceMapping`'s
// `GROUND_POLE_EPSILON`), so the ray-sphere walk uses the same center the path
// material does. Getting the sign wrong flips the walk to the mirrored point.
const MODEL_SHADOW_CENTER_GLSL = "vec3( 0.0, -uPlanetRadius - 0.2, 0.0 )";

/**
 * Wraps a `MeshStandardMaterial`'s `onBeforeCompile` so it casts the analytical
 * cloud shadow, sampling the shared weather field along the key-light direction
 * from the fragment's TRUE WORLD position. The model meshes carry their own
 * pose (a tower's footing, an enemy's surface placement), so the projection
 * needs the world point, not the mesh's object-space position — hence the
 * `modelMatrix` varying (the tile/path materials bake their frames differently;
 * see `planetTileMaterial` / `pathMaterial`).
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
    // The module-singleton uniform objects are bound by reference, so the
    // shell's per-frame drift and on/off gate reach every consumer without a
    // per-material copy that could drift apart.
    shader.uniforms["uCloudCoverage"] = cloudShadowUniforms.uCloudCoverage;
    shader.uniforms["uCloudNoiseScale"] =
      cloudShadowUniforms.uCloudNoiseScale;
    shader.uniforms["uCloudDrift"] = cloudShadowUniforms.uCloudDrift;
    shader.uniforms["uCloudShellRadius"] =
      cloudShadowUniforms.uCloudShellRadius;
    shader.uniforms["uPlanetRadius"] = cloudShadowUniforms.uPlanetRadius;
    shader.uniforms["uCloudShadowStrength"] =
      cloudShadowUniforms.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vCloudWorldPos;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
vCloudWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vCloudWorldPos;
${CLOUD_SHADOW_DECL_GLSL}`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
${cloudShadowProjection("vCloudWorldPos", MODEL_SHADOW_CENTER_GLSL)}`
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
