import { Color, MeshStandardMaterial } from "three";

import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

type CreatePathMaterialParams = {
  color: string;
  /** Lighter tone for the worn highlights. */
  highlight: string;
  /** Darker tone for the grit pits. */
  shadow: string;
};

// The worn-stone field is the planet's shared regolith noise (`terrainNoise`),
// inlined verbatim and ported to JS in the test so they can't drift apart.

/**
 * Worn-stone path material: mottling, grain, and grit specks painted in world
 * XZ — one continuous surface across every baked strip chunk (no UV seams, no
 * texture asset). The fragment normal uses the closed-form FBM gradient (the
 * test checks it against finite differences); the bump stays small. One GLSL
 * program is shared by every path (`customProgramCacheKey`).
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

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
 varying vec3 vPathWorldPos;
 uniform vec3 uPathHighlight;
 uniform vec3 uPathShadow;
 ${TERRAIN_NOISE_GLSL}`
    );

    // modelMatrix is the identity here, so this is the world position.
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
 varying vec3 vPathWorldPos;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
 vPathWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
    );

    // Color: mottling, grain, and specks sampled in world XZ.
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
 }`
    );

    // Roughness: the grain breathes the specular slightly.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
 {
 	vec2 rp = vPathWorldPos.xz;
 	float rGrain = terrainFbm( rp * 5.0 );
 	roughnessFactor *= 0.9 + 0.1 * ( 0.5 + rGrain * 0.5 );
 }`
    );

    // Bump: tilt the normal against the grain's slope (the minus makes light
    // travel across the surface).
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

  // Tints ride uniforms, not program variants: one compile for every path.
  mat.customProgramCacheKey = () => "path_stone";

  return mat;
};
