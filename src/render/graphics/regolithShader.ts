import { Color, type WebGLProgramParametersWithUniforms } from "three";

import {
  CLOUD_SHADOW_PROJECTION_GLSL,
  bindCloudShadow,
  configureCloudShadowUniforms,
} from "./cloudShadow";
import {
  CRACK_SOFTNESS,
  TERRAIN_NOISE_GLSL,
  TERRAIN_NORMAL_GLSL,
} from "./terrainNoise";

export type RegolithParams = {
  baseColor: string;
  metalness: number;
  roughness: number;
  regolithHighlight: string;
  regolithShadow: string;
  crackColor?: string;
  crackWidth?: number;
  crackDarkness?: number;
  reliefStrength?: number;
  planetRadius?: number;
};

// Keep these samples in main scope. Color, roughness and relief all need the
// same weathering masks, and repeating FBM per channel is costly on SwiftShader.
const REGOLITH_COLOR = /* glsl */ `
vec2 groundXZ = vPlanetWorldPos.xz;
float footprint = terrainFootprint( groundXZ );
float broadTone = terrainFbm( groundXZ * 0.05 + vec2( 2.3, 5.1 ) );
float basin = smoothstep( 0.15, 0.45, terrainFbm( groundXZ * 0.03 + vec2( 8.9, 1.7 ) ) );

// Oblique beds of exposed rock, broken up by smaller faults. The transpose
// takes slopes in the stretched field back into the planet's tangent frame.
mat2 bedding = mat2( 0.107, -0.24, 0.062, 0.42 );
vec3 bed = terrainFbmGradient( bedding * groundXZ + vec2( 4.7, 9.1 ), footprint * 0.49 );
mat2 fracture = mat2( 0.79, -1.38, 0.53, 2.3 );
vec3 fault = terrainFbmGradient( fracture * groundXZ + vec2( 1.2, 3.7 ), footprint * 2.7 );
vec3 grain = terrainFbmGradient( groundXZ * 6.0, footprint * 6.0 );
float grit = terrainSample( groundXZ * 25.0 ).x * ( 1.0 - smoothstep( 0.006, 0.02, footprint ) );
float deposit = bed.x + fault.x * 0.25 + grain.x * 0.13 + grit * 0.045;
float edgeBlur = min( 0.12, footprint * 0.5 );
float stone = smoothstep( -0.006 - edgeBlur, 0.038 + edgeBlur, deposit );
float ledge = 1.0 - smoothstep( 0.004, 0.045, abs( deposit - 0.042 ) );
ledge *= 1.0 - smoothstep( 0.045, 0.22, footprint );
float split = fault.x + grain.x * 0.5 + grit * 0.18;
float mineral = stone * smoothstep( 0.155, 0.245, split );
float crackMask = planetCrackField( groundXZ, footprint, uCrackWidth )
  * ( 0.11 + 0.36 * stone ) * smoothstep( -0.22, 0.08, split ) * ( 1.0 - smoothstep( 0.045, 0.15, footprint ) );

vec3 reg = diffuseColor.rgb * ( 1.13 + 0.78 * broadTone - 0.42 * bed.x );
reg = mix( reg, uRegolithShadow, 0.55 * basin );
reg *= mix( vec3( 1.41, 1.26, 1.12 ), vec3( 0.74, 0.86, 0.95 ), stone );
reg *= 1.0 + ( 0.39 + stone * 0.45 ) * fault.x + 0.62 * grain.x + 0.42 * grit;
reg = mix( reg, uRegolithHighlight, 0.095 * ledge + 0.08 * mineral );
diffuseColor.rgb = mix( reg, uCrackColor, uCrackDarkness * crackMask );
`;

export const bindRegolith = (
  shader: WebGLProgramParametersWithUniforms,
  params: RegolithParams,
  sideShading = ""
): void => {
  Object.assign(shader.uniforms, {
    uRegolithHighlight: { value: new Color(params.regolithHighlight) },
    uRegolithShadow: { value: new Color(params.regolithShadow) },
    uCrackColor: { value: new Color(params.crackColor ?? "#0b0f14") },
    uCrackWidth: { value: params.crackWidth ?? CRACK_SOFTNESS },
    uCrackDarkness: { value: params.crackDarkness ?? 0.82 },
    uReliefStrength: { value: params.reliefStrength ?? 0.9 },
  });
  if (params.planetRadius != null && params.planetRadius > 0) {
    configureCloudShadowUniforms(params.planetRadius);
  }
  bindCloudShadow(shader);

  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
varying vec3 vPlanetWorldPos;
uniform vec3 uRegolithHighlight;
uniform vec3 uRegolithShadow;
uniform vec3 uCrackColor;
uniform float uCrackWidth;
uniform float uCrackDarkness;
uniform float uReliefStrength;
${TERRAIN_NOISE_GLSL}
${TERRAIN_NORMAL_GLSL}`
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
${REGOLITH_COLOR}
${sideShading}
${CLOUD_SHADOW_PROJECTION_GLSL}`
    )
    .replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
roughnessFactor = clamp( roughnessFactor + 0.10 - 0.08 * stone - 0.13 * mineral + 0.12 * crackMask, 0.0, 1.0 );`
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
vec2 slope = ( 0.48 + ledge * 0.7 ) * transpose( bedding ) * bed.yz
  + ( 0.04 + 0.067 * stone ) * transpose( fracture ) * fault.yz + 0.125 * grain.yz;
normal = terrainNormal( normal, uReliefStrength * slope );`
    )
    .replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
// Unconsolidated dust scatters grazing reflections. Only small mineral
// faces retain much of the sky reflection.
float sheenWeight = ( 0.29 + 0.11 * stone + 0.27 * mineral ) * ( 1.0 - crackMask );
reflectedLight.directSpecular *= sheenWeight;
reflectedLight.indirectSpecular *= sheenWeight;`
    );
};
