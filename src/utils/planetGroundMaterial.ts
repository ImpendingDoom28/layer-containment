import { Color, MeshStandardMaterial } from "three";

import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

export type PlanetGroundMaterialParams = {
  baseColor: string;
  metalness: number;
  roughness: number;
  regolithHighlight: string;
  regolithShadow: string;
  crackColor?: string;
  crackWidth?: number;
  crackDarkness?: number;
  /** Normal-tilt strength for the coarse relief; shared with the tile tops. */
  reliefStrength?: number;
};

/**
 * The planet's exposed ring: the same procedural regolith as the land-tile
 * tops, sampled in world-space XZ so the surface is continuous. The crack
 * field is evaluated once per fragment and kept cheap under software GL.
 * One shared material per scene (`customProgramCacheKey`).
 */
export const createPlanetGroundMaterial = (
  params: PlanetGroundMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.baseColor,
    metalness: params.metalness,
    roughness: params.roughness,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uRegolithHighlight"] = {
      value: new Color(params.regolithHighlight),
    };
    shader.uniforms["uRegolithShadow"] = {
      value: new Color(params.regolithShadow),
    };
    shader.uniforms["uCrackColor"] = {
      value: new Color(params.crackColor ?? "#0b0f14"),
    };
    shader.uniforms["uCrackWidth"] = {
      value: params.crackWidth ?? 0.055,
    };
    shader.uniforms["uCrackDarkness"] = {
      value: params.crackDarkness ?? 0.82,
    };
    shader.uniforms["uReliefStrength"] = {
      value: params.reliefStrength ?? 0.9,
    };

    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
varying vec3 vPlanetWorldPos;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
vPlanetWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
uniform vec3 uRegolithHighlight;
uniform vec3 uRegolithShadow;
uniform vec3 uCrackColor;
uniform float uCrackWidth;
uniform float uCrackDarkness;
uniform float uReliefStrength;
varying vec3 vPlanetWorldPos;
${TERRAIN_NOISE_GLSL}`
    );

    // Color: the tile regolith field at the sphere's own world position.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
// Computed once at main() scope and reused by the roughness chunk —
// re-evaluating per chunk stalled the GPU-less CI runners.
float crackField = planetCrackField( vPlanetWorldPos.xz * 1.6 );
{
	vec2 gp = vPlanetWorldPos.xz;
	float mottle = terrainFbm( gp * 0.9 );
	float grain = terrainFbm( gp * 5.0 );
	float tone = terrainFbm( gp * 0.35 + vec2( 4.7, 9.1 ) );
	float speckle = smoothstep( 0.32, 0.46, terrainValueNoise( gp * 14.0 ) );
	float grit = smoothstep( 0.36, 0.5, terrainValueNoise( gp * 26.0 + vec2( 3.7, 9.2 ) ) );
	float seam = smoothstep( 0.47, 0.5, abs( terrainValueNoise( gp * 4.5 + vec2( 7.3, 1.9 ) ) ) );
	vec3 reg = diffuseColor.rgb;
	reg *= 0.92 + 0.16 * ( 0.5 + mottle * 0.6 + grain * 0.4 );
	reg *= 1.0 + tone * 0.12;
	reg = mix( reg, uRegolithHighlight, speckle * 0.16 );
	reg = mix( reg, uRegolithShadow, grit * 0.22 );
	reg *= 1.0 - seam * 0.18;
	// Cracks gather into soft patches; a zero mask keeps the regolith.
	float crackMask = smoothstep( 0.0, uCrackWidth, crackField ) * smoothstep( -0.1, 0.35, tone );
	reg = mix( reg, reg * ( 1.0 - uCrackDarkness ) + uCrackColor * 0.08, crackMask );
	diffuseColor.rgb = reg;
}`
    );

    // Roughness: cracks read rougher still (recesses scatter light).
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
{
	float rGrain = terrainFbm( vPlanetWorldPos.xz * 5.0 );
	roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );
	roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );
}`
    );

    // Bump: tilt the normal against two height fields (coarse relief + fine
    // grain); both tilts ride the uniform strength.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
{
	vec2 bp = vPlanetWorldPos.xz;
	vec3 reliefWorldGrad = terrainFbmGradient( bp * 0.35 + vec2( 4.7, 9.1 ) ) * 0.35;
	vec3 reliefViewGrad = ( viewMatrix * vec4( reliefWorldGrad, 0.0 ) ).xyz;
	vec3 grainWorldGrad = terrainFbmGradient( bp * 5.0 ) * 5.0;
	vec3 grainViewGrad = ( viewMatrix * vec4( grainWorldGrad, 0.0 ) ).xyz;
	normal = normalize( normal - uReliefStrength * reliefViewGrad - 0.06 * grainViewGrad );
}`
    );
  };

  mat.customProgramCacheKey = () => "planet_ground";

  return mat;
};
