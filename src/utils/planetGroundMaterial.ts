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
};

/**
 * The planet sphere's exposed ring (the ground around the board): the same
 * procedural regolith as the land-tile tops (`planetTileMaterial`), sampled
 * in world-space XZ with the shared planet terrain field (`terrainNoise`),
 * so the surface runs continuously from a tile top across the exposed
 * planet — no per-tile patchwork, no UV seams, no texture asset.
 *
 * The land-tile tops are flush with the sphere, so the ring is the same-level
 * continuation of the board terrain: the same field, sampled at the sphere's
 * own positions and darkened, so a tile top and the ring around it are
 * obviously the same material and the ring stays a step quieter than the
 * board. The FBM grain
 * also modulates the roughness and the fragment normal (tilted against the
 * analytic gradient, the same closed-form derivative the path material uses),
 * kept small so the planet reads as weathered stone, not relief.
 *
 * The shared field carries the planet's crack lines (`planetCrackField` in
 * `terrainNoise`): thin recessed lines (a dark color mix, a roughness lift,
 * and a normal tilt away from each line's slope) so the planet reads as
 * weathered stone with real depth, not a flat painted surface. The tint,
 * width and darkness ride uniforms, so every sphere in the scene shares one
 * program.
 *
 * One shared material per scene: tints ride uniforms and there is no
 * per-tile state, so a single GLSL program serves the whole sphere
 * (`customProgramCacheKey`).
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
varying vec3 vPlanetWorldPos;
${TERRAIN_NOISE_GLSL}`
    );

    // Color: the tile regolith field at the sphere's own world position
    // (offset from the tile tops' sample points), darkened to read as the
    // terrain under the slabs; the crack lines carve the surface recessed
    // (a dark mix toward the crack tint, kept narrow).
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
// The crack field is expensive under software GL (each planetCrackField
// evaluates three FBM octaves), so it is computed once here at main() scope
// and reused by the roughness and normal chunks below — re-evaluating it per
// chunk multiplied the fragment cost and stalled the WebGL scene on the
// GPU-less CI runners. The forward-difference gradient reuses the centre
// sample, so the whole crack treatment costs three field evaluations.
vec2 crackP = vPlanetWorldPos.xz * 1.6;
float crackField = planetCrackField( crackP );
float crackDx = planetCrackField( crackP + vec2( 0.02, 0.0 ) ) - crackField;
float crackDz = planetCrackField( crackP + vec2( 0.0, 0.02 ) ) - crackField;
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
	// The cracks gather into soft patches (the low-frequency tone field,
	// already computed above, stands in for a second crack sample).
	float crackMask = smoothstep( 0.0, uCrackWidth, crackField ) * smoothstep( -0.1, 0.35, tone );
	reg = mix( reg * ( 1.0 - uCrackDarkness ) + uCrackColor * 0.08, reg, crackMask );
	diffuseColor.rgb = reg * 0.86;
}`
    );

    // Roughness: matte stone whose grain breathes the specular slightly; the
    // cracks read rougher still (the recesses scatter light, not reflect it).
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
{
	float rGrain = terrainFbm( vPlanetWorldPos.xz * 5.0 );
	roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );
	roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );
}`
    );

    // Bump: tilt the fragment normal against the grain's slope along the
    // closed-form FBM gradient (the minus makes light travel across the
    // surface) — the same technique as the path material. The crack lines
    // tilt the normal harder (the recess walls), away from each line's slope,
    // so the lines read as cuts in the rock rather than painted lines.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
{
	vec2 bp = vPlanetWorldPos.xz;
	vec3 groundWorldGrad = terrainFbmGradient( bp * 5.0 ) * 5.0;
	vec3 groundViewGrad = ( viewMatrix * vec4( groundWorldGrad, 0.0 ) ).xyz;
	normal = normalize( normal - 0.06 * groundViewGrad );
	vec3 crackViewGrad = ( viewMatrix * vec4( crackDx * 25.0, 0.0, crackDz * 25.0, 0.0 ) ).xyz;
	normal = normalize( normal + 0.09 * crackViewGrad );
}`
    );
  };

  // Tints ride uniforms: one program for the whole scene's sphere.
  mat.customProgramCacheKey = () => "planet_ground";

  return mat;
};
