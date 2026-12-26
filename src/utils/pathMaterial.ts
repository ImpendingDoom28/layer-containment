import { Color, MeshStandardMaterial } from "three";

import {
  CLOUD_SHADOW_DECL_GLSL,
  cloudShadowProjection,
  cloudShadowUniforms,
  configureCloudShadowUniforms,
} from "./cloudShadow";
import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

type CreatePathMaterialParams = {
  color: string;
  /** Lighter tone for the worn highlights (specks). */
  highlight: string;
  /** Darker tone for the grit pits. */
  shadow: string;
  /** The planet radius (world units) for the analytical cloud-shadow
      projection's per-board scalars. The projection itself is gated by the
      shared strength uniform, which `PlanetClouds` writes on mount/unmount —
      scenes without the shell keep it at 0 and the surface is untouched. */
  planetRadius?: number;
};

// The worn-stone field is the planet's shared regolith noise (see
// `terrainNoise`) — the same hash/value-noise/FBM/analytic-gradient as the
// tile and ground materials — so the path and the regolith sample one
// continuous surface family. Inlined verbatim into the fragment shader and
// ported to JS in the test, so the GLSL and the numerical test can never
// drift apart.

/**
 * A worn-stone `MeshStandardMaterial` for the path surface: low-frequency
 * tonal mottling, fine grain, and sparse grit specks painted in the mesh's own
 * (object) space, so every path strip and corner tile on the planet shares one
 * continuous surface — no UV seams between the ~2,000 baked strip chunks, and
 * no texture asset to load. The pattern turns WITH the mesh when the planet
 * spins (the main menu turns the whole board), instead of sliding across it.
 *
 * The field modulates the base color, the roughness, and the fragment normal
 * (the grain through the analytic gradient of the FBM, closed form: each
 * value-noise octave differentiates as `a_i * 2.13^i * u'(f)` with
 * `u' = 6 f (1 - f)` — the test checks it against finite differences), all
 * sampled in the mesh's own XZ. The speck masks are band-limited
 * (lattice-interpolated noise, not a thresholded raw hash, so they do not
 * flicker when the camera pans), and the bump is kept small: at the game's
 * camera distance the grain is a whisper of relief, not a relief map. One GLSL
 * program is shared by every path in the scene (`customProgramCacheKey`), so
 * the material is created once per level load.
 */
export const createPathMaterial = (
  params: CreatePathMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.color,
    metalness: 0.05,
    roughness: 0.9,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uPathHighlight"] = {
      value: new Color(params.highlight),
    };
    shader.uniforms["uPathShadow"] = { value: new Color(params.shadow) };
    // The analytical cloud shadow reads the module-singleton uniform objects
    // (the shell's frame loop writes the drift and the on/off gate; see
    // `cloudShadow.ts`), so the per-board scalars are written here too — the
    // material is created once per scene and the cache key stays constant.
    if (params.planetRadius != null && params.planetRadius > 0) {
      configureCloudShadowUniforms(params.planetRadius);
    }
    shader.uniforms["uCloudCoverage"] = cloudShadowUniforms.uCloudCoverage;
    shader.uniforms["uCloudSharpness"] = cloudShadowUniforms.uCloudSharpness;
    shader.uniforms["uCloudNoiseScale"] = cloudShadowUniforms.uCloudNoiseScale;
    shader.uniforms["uCloudDrift"] = cloudShadowUniforms.uCloudDrift;
    shader.uniforms["uCloudShellRadius"] =
      cloudShadowUniforms.uCloudShellRadius;
    shader.uniforms["uPlanetRadius"] = cloudShadowUniforms.uPlanetRadius;
    shader.uniforms["uCloudShadowStrength"] =
      cloudShadowUniforms.uCloudShadowStrength;

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
 varying vec3 vPathWorldPos;
 uniform vec3 uPathHighlight;
 uniform vec3 uPathShadow;
 ${TERRAIN_NOISE_GLSL}
 ${CLOUD_SHADOW_DECL_GLSL}`
    );

    // `transformed` is the mesh's OWN (object) position. The pattern is sampled
    // in object space, not world space: the surface texture then turns WITH the
    // mesh when the planet spins (the main menu turns the whole board), instead
    // of sliding across it. The strip geometry is baked in world space and the
    // mesh carries no transform of its own, so its object space is the board's
    // natural frame — every strip chunk still shares one continuous field.
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
 varying vec3 vPathWorldPos;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
 vPathWorldPos = transformed;`
    );

    // Color: low-frequency mottling (large tonal patches), fine grain, and
    // sparse specks — all sampled in the mesh's own XZ so the pattern is
    // continuous across every strip chunk AND turns with the planet.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
 {
 	vec2 pp = vPathWorldPos.xz;
 	float mottle = terrainFbm( pp * 0.9 + vec2( 3.1, 7.7 ) );
 	float grain = terrainFbm( pp * 5.0 );
 	float fleck = smoothstep( 0.30, 0.44, terrainValueNoise( pp * 12.0 ) );
 	float grit = smoothstep( 0.34, 0.46, terrainValueNoise( pp * 22.0 + vec2( 3.7, 9.2 ) ) );
 	diffuseColor.rgb *= 0.9 + 0.2 * ( 0.5 + mottle * 0.5 + grain * 0.35 );
  diffuseColor.rgb = mix( diffuseColor.rgb, uPathHighlight, fleck * 0.10 );
  diffuseColor.rgb = mix( diffuseColor.rgb, uPathShadow, grit * 0.20 );
}
 ${cloudShadowProjection(
   "vPathWorldPos",
   "vec3( 0.0, -uPlanetRadius - 0.2, 0.0 )"
 )}`
    );

    // Roughness: the ground is matte and the grain breathes the specular slightly,
    // so the response is no longer a uniform gray.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
 {
 	vec2 rp = vPathWorldPos.xz;
 	float rGrain = terrainFbm( rp * 5.0 );
 	roughnessFactor *= 0.9 + 0.1 * ( 0.5 + rGrain * 0.5 );
 }`
    );

    // Bump: tilt the fragment normal against the grain's slope (the minus,
    // like the water ripple, is what makes light travel across the surface) along
    // the closed-form FBM gradient.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
 {
 	vec2 bp = vPathWorldPos.xz;
 	vec3 pathWorldGrad = terrainFbmGradient( bp * 5.0 ) * 5.0;
 	vec3 pathViewGrad = ( viewMatrix * vec4( pathWorldGrad, 0.0 ) ).xyz;
 	normal = normalize( normal - 0.06 * pathViewGrad );
 }`
    );
  };

  // Tints ride uniforms, not program variants: one compile for every path in
  // the scene.
  mat.customProgramCacheKey = () => "path_stone";

  return mat;
};
