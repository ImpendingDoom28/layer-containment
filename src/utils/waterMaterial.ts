import { Color, MeshStandardMaterial } from "three";

/** Shared per-frame time uniform: one object referenced by every water
 * material, so a single write animates all water bodies in the scene. */
export type WaterTimeUniform = { value: number };

type CreateWaterMaterialParams = {
  color: string;
  time: WaterTimeUniform;
  glow: string;
  /** Peak vertex displacement in world units; `0` keeps the mesh geometrically
   * flat (shading only). */
  amplitude: number;
  /** Local Y of the mesh's top face; only the top face and the side top ring
   * within 1% of it are displaced, keeping the mesh watertight. */
  topY: number;
};

/** Peak vertex displacement (world units). Must stay below the 0.025 clearance
 * to the shore: the wave field's real peak is ~0.78 (not the 0.5 a rough bound
 * assumes), keeping the swell at ±~0.020. */
export const WATER_AMPLITUDE = 0.025;

// Shared wave-field GLSL, included verbatim in both vertex and fragment
// shaders so silhouette, lighting, and displacement sample one field. Exported
// for the shader-compile gate script.
export const WATER_WAVE_GLSL = `
float waterHash( vec2 p ) {
	return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}
float waterValueNoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	vec2 u = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( waterHash( i ), waterHash( i + vec2( 1.0, 0.0 ) ), u.x ),
		mix( waterHash( i + vec2( 0.0, 1.0 ) ), waterHash( i + vec2( 1.0, 1.0 ) ), u.x ),
		u.y
	) - 0.5;
}
float waterFbm( vec2 p ) {
	float v = 0.0;
	float a = 0.5;
	for ( int i = 0; i < 3; i++ ) {
		v += a * waterValueNoise( p );
		p = p * 2.13 + 11.7;
		a *= 0.5;
	}
	return v;
}
float waterWave1( vec2 p ) { return sin( p.x * 2.1 + uWaterTime * 0.9 ); }
float waterWave2( vec2 p ) { return sin( ( p.x * 0.6 + p.y * 1.7 ) * 1.8 - uWaterTime * 0.7 ); }
float waterWave3( vec2 p ) { return sin( ( p.x * 0.9 - p.y * 1.3 ) * 1.1 + uWaterTime * 0.5 ); }
float waterWave4( vec2 p ) { return sin( ( p.x * 4.3 + p.y * 2.9 ) * 1.4 + uWaterTime * 1.6 ); }
float waterHeight( vec2 p ) {
	float waves = ( waterWave1( p ) * 0.5 + waterWave2( p ) * 0.3
 		+ waterWave3( p ) * 0.2 + waterWave4( p ) * 0.15 ) * 0.5;
	// Drifting FBM stays in world space so adjacent tiles never seam.
	float drift = uWaterTime * 0.12;
	return waves + waterFbm( vec2( p.x + drift, p.y - drift * 0.7 ) ) * 0.55;
}`;

// Vertex-side GLSL. Exported for the shader gate.
export const WATER_VERTEX_DISPLACE_GLSL = `
uniform float uWaterTime;
uniform float uWaterAmplitude;
uniform float uWaterTopY;
${WATER_WAVE_GLSL}
float waterElevated( float y ) {
	// Top face plus the side top ring (within 1% of the top Y).
	return step( uWaterTopY - 0.01, y );
}`;

// Fragment-side GLSL. Exported for the shader gate.
export const WATER_FRAGMENT_GLSL = `
uniform float uWaterTime;
uniform vec3 uWaterGlow;
varying vec3 vWaterWorldPos;
${WATER_WAVE_GLSL}
// Fold waterHeight's real peak (~0.78) into a ~[0, 1] ripple so troughs don't
// drive emissive/roughness terms to zero (dark drifting patch).
float waterRipple( vec2 p ) { return ( waterHeight( p ) * 0.6 + 0.5 ) * 0.9; }
// Central differences of waterHeight: exact for sines AND FBM. Returns the
// world-space XZ slope as a 3-vector.
vec3 waterRippleGradient( vec2 p ) {
	const float eps = 0.035;
	float gx = ( waterHeight( p + vec2( eps, 0.0 ) )
		- waterHeight( p - vec2( eps, 0.0 ) ) ) / ( 2.0 * eps );
	float gz = ( waterHeight( p + vec2( 0.0, eps ) )
		- waterHeight( p - vec2( 0.0, eps ) ) ) / ( 2.0 * eps );
	return vec3( gx, 0.0, gz );
}`;

/** MeshStandardMaterial with a ripple in emissive, tint, roughness, normal,
 * and (when `amplitude > 0`) vertex positions. Driven by world-space XZ, not
 * per-mesh UVs, so adjacent tiles share one continuous wave field. One GLSL
 * program is shared by every water material (`customProgramCacheKey`). */
export const createWaterMaterial = (
  params: CreateWaterMaterialParams
): MeshStandardMaterial => {
  const mat = new MeshStandardMaterial({
    color: params.color,
    emissive: new Color(params.glow),
    // Dimmed toward the body color so water reads as depth, not a neon slab.
    emissiveIntensity: 0.07,
    metalness: 0.28,
    roughness: 0.18,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms["uWaterTime"] = params.time;
    shader.uniforms["uWaterGlow"] = { value: new Color(params.glow) };
    shader.uniforms["uWaterAmplitude"] = { value: params.amplitude };
    shader.uniforms["uWaterTopY"] = { value: params.topY };

    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
 varying vec3 vWaterWorldPos;
${WATER_VERTEX_DISPLACE_GLSL}`
    );

    // Displacing right after begin_vertex feeds the projection, world position,
    // and shadow position, so the swelled surface, silhouette, and shadows stay
    // in phase. Wave field sampled in world XZ (adjacent tiles share one
    // continuous swell); push along local Y (radial normal).
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
 vec3 waterLocal = transformed;
 vec2 waterWorldXZ = ( modelMatrix * vec4( waterLocal, 1.0 ) ).xz;
 transformed.y += uWaterAmplitude * waterHeight( waterWorldXZ ) * waterElevated( waterLocal.y );`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
 vWaterWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
${WATER_FRAGMENT_GLSL}`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "vec3 totalEmissiveRadiance = emissive;",
      `float waterR = waterRipple( vWaterWorldPos.xz );
 vec3 totalEmissiveRadiance = emissive * ( 0.6 + 0.7 * waterR ) + uWaterGlow * waterR * 0.12;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
 diffuseColor.rgb *= ( 0.94 + 0.12 * waterR );`
    );

    // Roughness modulation makes reflections shimmer with the wave.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
 roughnessFactor = roughnessFactor * ( 0.7 + 0.6 * waterR );`
    );

    // Normal tilts AGAINST the slope (the minus makes the highlight travel up
    // the wave face); gradient rotated into view space for correct tilt.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
 vec3 waterWorldGrad = waterRippleGradient( vWaterWorldPos.xz );
 vec3 waterViewGrad = ( viewMatrix * vec4( waterWorldGrad, 0.0 ) ).xyz;
 normal = normalize( normal - 0.12 * waterViewGrad );`
    );
  };

  // Per-material uniforms only; one compile for the whole scene.
  mat.customProgramCacheKey = () => "water_ripple";

  return mat;
};

// Keyed by the clock object so each canvas gets materials bound to its own
// time uniform. WeakMap drops the sub-map when a canvas unmounts.
const waterMaterialCache = new WeakMap<
  WaterTimeUniform,
  Map<string, MeshStandardMaterial>
>();

/** Cached material shared by bodies of the same color+size on the same clock;
 * lives as long as the clock, so callers must not dispose them. */
export const getWaterMaterial = (
  color: string,
  time: WaterTimeUniform,
  glow: string,
  amplitude: number,
  topY: number
): MeshStandardMaterial => {
  const key = `${color.toLowerCase()}|${amplitude}|${topY}`;
  let byColor = waterMaterialCache.get(time);
  if (!byColor) {
    byColor = new Map();
    waterMaterialCache.set(time, byColor);
  }
  const existing = byColor.get(key);
  if (existing) {
    return existing;
  }
  const material = createWaterMaterial({ color, time, glow, amplitude, topY });
  byColor.set(key, material);
  return material;
};
