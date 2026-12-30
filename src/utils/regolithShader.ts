export const REGOLITH_UNIFORMS = /* glsl */ `uniform vec3 uRegolithHighlight;
uniform vec3 uRegolithShadow;
uniform vec3 uCrackColor;
uniform float uCrackWidth;
uniform float uCrackDarkness;
uniform float uReliefStrength;`;
export const REGOLITH_NORMAL = /* glsl */ `#include <normal_fragment_maps>
{
	vec2 bp = vPlanetWorldPos.xz;
	vec3 reliefWorldGrad = terrainFbmGradient( bp * 0.35 + vec2( 4.7, 9.1 ) ) * 0.35;
	vec3 reliefViewGrad = ( viewMatrix * vec4( reliefWorldGrad, 0.0 ) ).xyz;
	vec3 grainWorldGrad = terrainFbmGradient( bp * 5.0 ) * 5.0;
	vec3 grainViewGrad = ( viewMatrix * vec4( grainWorldGrad, 0.0 ) ).xyz;
	normal = normalize( normal - uReliefStrength * reliefViewGrad - 0.06 * grainViewGrad );
}`;
export const REGOLITH_ROUGHNESS = /* glsl */ `#include <roughnessmap_fragment>
{
	float rGrain = terrainFbm( vPlanetWorldPos.xz * 5.0 );
	roughnessFactor *= 0.92 + 0.08 * ( 0.5 + rGrain * 0.5 );
	roughnessFactor = min( 1.0, roughnessFactor + smoothstep( 0.0, uCrackWidth, crackField ) * 0.06 );
}`;
