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
  /** Normal-tilt strength for the coarse relief (world-space low-frequency
      height field); shared with the tile tops so the board and the ring read
      as one surface. Small values keep the planet weathered stone, not
      mountains. */
  reliefStrength?: number;
};

/**
 * The planet sphere's exposed ring (the ground around the board): the same
 * procedural regolith as the land-tile tops (`planetTileMaterial`), sampled
 * in world-space XZ with the shared planet terrain field (`terrainNoise`),
 * so the surface runs continuously from a tile top across the exposed
 * planet — no per-tile patchwork, no UV seams, no texture asset.
 *
 * The land-tile tops are flush with the sphere, so the ring is the same-level
 * continuation of the board terrain: the identical field and the identical
 * tonal treatment as the tile tops (`planetTileMaterial`), sampled at the
 * sphere's own positions, so a tile top and the ring around it are one
 * continuous surface in one color. The FBM grain
 * also modulates the roughness and the fragment normal (tilted against the
 * analytic gradient, the same closed-form derivative the path material uses),
 * kept small so the planet reads as weathered stone, not relief. On top of
 * that fine grain the normal also tilts against a coarse relief height field
 * (the low-frequency tone field, the same sample the color uses as a height
 * map), so gentle dunes and hollows catch the directional light — a sense of
 * terrain depth without touching the flat, analytically-picked gameplay
 * surface.
 *
 * The shared field carries the planet's crack lines (`planetCrackField` in
 * `terrainNoise`): thin recessed lines (a dark color mix and a roughness
 * lift) so the planet reads as weathered stone with real depth, not a flat
 * painted surface. The field is evaluated once per fragment and kept to a
 * single FBM octave stack (no domain warp, no normal tilt) so the fragment
 * shader stays cheap under software GL. The tint, width and darkness ride
 * uniforms, so every sphere in the scene shares one program.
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
    shader.uniforms["uReliefStrength"] = {
      value: params.reliefStrength ?? 0.62,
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

    // Color: the tile regolith field at the sphere's own world position
    // (offset from the tile tops' sample points) — the exact same treatment
    // as the tile tops, so the ring and the board are one color; the crack
    // lines carve the surface recessed (a dark mix toward the crack tint,
    // kept narrow) on top of it.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
// The crack field is expensive under software GL (each planetCrackField
// evaluates three FBM octaves), so it is computed once here at main() scope
// and reused by the roughness chunk below — re-evaluating it per chunk
// multiplied the fragment cost and stalled the WebGL scene on the GPU-less CI
// runners (the Playwright suite ran past its job budget). The recesses read
// through the colour and roughness alone; a finite-difference normal tilt was
// too costly to keep.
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
	// The cracks gather into soft patches (the low-frequency tone field,
	// already computed above, stands in for a second crack sample), carved
	// as recesses on top of the ring's board-matched color: a zero mask
	// keeps the regolith, a full mask darkens toward the crack tint.
	float crackMask = smoothstep( 0.0, uCrackWidth, crackField ) * smoothstep( -0.1, 0.35, tone );
	reg = mix( reg, reg * ( 1.0 - uCrackDarkness ) + uCrackColor * 0.08, crackMask );
	diffuseColor.rgb = reg;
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

    // Bump: tilt the fragment normal against two height fields — the coarse
    // relief (the low-frequency tone field as a height map: gentle dunes and
    // hollows the directional light rakes across) and the fine grain (the
    // FBM's analytic gradient, closed form, the same technique as the path
    // material). Both tilts ride the uniform strength so the ring and the
    // tile tops share one height model; the minus makes light travel across
    // the surface.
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

  // Tints ride uniforms: one program for the whole scene's sphere.
  mat.customProgramCacheKey = () => "planet_ground";

  return mat;
};
