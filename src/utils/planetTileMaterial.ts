import { Color, MeshStandardMaterial } from "three";

import { TERRAIN_NOISE_GLSL } from "./terrainNoise";

export type PlanetTileMaterialParams = {
  baseColor: string;
  emissive: string;
  emissiveIntensity: number;
  metalness: number;
  roughness: number;
  tileHalfHeight: number;
  regolithHighlight: string;
  regolithShadow: string;
  crackColor?: string;
  crackWidth?: number;
  crackDarkness?: number;
  /**
   * Normal-tilt strength for the coarse relief; shared with the exposed ring so
   * the board and the planet read as one surface. Small values = weathered stone.
   */
  reliefStrength?: number;
  transparent?: boolean;
  opacity?: number;
};

/**
 * The land-tile slab's regolith surface: procedural stone painted in world-space
 * XZ with the shared planet terrain field, so the tile tops and the exposed
 * ground sphere form one continuous surface (no UV seams, no texture asset).
 *
 * The side faces darken toward the base along the slab's local Y (a vertex-attribute
 * gradient, so no extra geometry). The fragment normal tilts against both a coarse
 * relief height field and the fine grain's analytic gradient, kept small so the
 * surface reads as weathered regolith rather than relief.
 *
 * All tints and the slab half-height ride uniforms, so every tile shares one GLSL
 * program (`customProgramCacheKey`) — no per-tile instance is needed at all.
 *
 * The shared field also carries the planet's crack lines (`planetCrackField`), so
 * a crack runs continuously from a tile top across the board rim into the planet.
 */
export const createPlanetTileMaterial = (
  params: PlanetTileMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.baseColor,
    emissive: params.emissive,
    emissiveIntensity: params.emissiveIntensity,
    metalness: params.metalness,
    roughness: params.roughness,
    transparent: params.transparent ?? false,
    opacity: params.opacity ?? 1,
  });

  const halfH = params.tileHalfHeight;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uTileHalfHeight"] = { value: halfH };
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
uniform float uTileHalfHeight;
varying float vPlanetTop;
varying vec3 vPlanetWorldPos;
varying float vPlanetLocalY;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
vPlanetWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vPlanetTop = float( transformed.y >= uTileHalfHeight - 0.0001 );
vPlanetLocalY = transformed.y;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
uniform float uTileHalfHeight;
uniform vec3 uRegolithHighlight;
uniform vec3 uRegolithShadow;
uniform vec3 uCrackColor;
uniform float uCrackWidth;
uniform float uCrackDarkness;
uniform float uReliefStrength;
varying float vPlanetTop;
varying vec3 vPlanetWorldPos;
varying float vPlanetLocalY;
${TERRAIN_NOISE_GLSL}`
    );

    // Sampled in world XZ so adjacent tiles and the ground sphere form one surface.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
// Each planetCrackField evaluates three FBM octaves, so it is computed once here at
// main() scope and reused by the roughness chunk — re-evaluating per chunk stalled
// the WebGL scene on the GPU-less CI runners. A finite-difference normal tilt was
// too costly to keep.
float crackField = planetCrackField( vPlanetWorldPos.xz * 1.6 );
{
	vec2 tp = vPlanetWorldPos.xz;
	float mottle = terrainFbm( tp * 0.9 );
	float grain = terrainFbm( tp * 5.0 );
	float tone = terrainFbm( tp * 0.35 + vec2( 4.7, 9.1 ) );
	float speckle = smoothstep( 0.32, 0.46, terrainValueNoise( tp * 14.0 ) );
	float grit = smoothstep( 0.36, 0.5, terrainValueNoise( tp * 26.0 + vec2( 3.7, 9.2 ) ) );
	float seam = smoothstep( 0.47, 0.5, abs( terrainValueNoise( tp * 4.5 + vec2( 7.3, 1.9 ) ) ) );
	vec3 reg = diffuseColor.rgb;
	reg *= 0.92 + 0.16 * ( 0.5 + mottle * 0.6 + grain * 0.4 );
	reg *= 1.0 + tone * 0.12;
	reg = mix( reg, uRegolithHighlight, speckle * 0.16 );
	reg = mix( reg, uRegolithShadow, grit * 0.22 );
	reg *= 1.0 - seam * 0.18;
	// The low-frequency tone field stands in for a second crack sample.
	float crackMask = smoothstep( 0.0, uCrackWidth, crackField ) * smoothstep( -0.1, 0.35, tone );
	reg = mix( reg, reg * ( 1.0 - uCrackDarkness ) + uCrackColor * 0.08, crackMask );
	float side = 1.0 - vPlanetTop;
	float sideGrad = 1.0 - smoothstep( -uTileHalfHeight, uTileHalfHeight, vPlanetLocalY );
	float sideGrain = 0.82 + 0.18 * ( 0.5 + grain * 0.5 );
	float sideDark = 0.82 + 0.18 * ( 1.0 - sideGrad );
	diffuseColor.rgb = reg * mix( 1.0, sideGrain * sideDark, side );
}`
    );

    // Matte regolith: the grain breathes the specular slightly, the cracks rougher still.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
{
	float rGrain = terrainFbm( vPlanetWorldPos.xz * 5.0 );
	roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );
	roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );
}`
    );

    // Both tilts ride the uniform strength so the tile tops and the exposed ring
    // share one height model; the minus is what makes light travel across the surface.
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

  // The tint extremes and half-height are uniforms, not program source.
  mat.customProgramCacheKey = () => "planet_tile";

  return mat;
};
