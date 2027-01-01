// All distances are in the planet's own XZ plane, including the vein carrier.
export const CRACK_SCALE = 1.6;
export const CRACK_SOFTNESS = 0.055;

export const TERRAIN_NOISE_GLSL = /* glsl */ `
float terrainHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}

// Value and analytic XZ derivatives share the four lattice reads.
vec3 terrainSample( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = terrainHash( i );
  float b = terrainHash( i + vec2( 1.0, 0.0 ) );
  float c = terrainHash( i + vec2( 0.0, 1.0 ) );
  float d = terrainHash( i + vec2( 1.0, 1.0 ) );
  float low = mix( a, b, u.x );
  float high = mix( c, d, u.x );
  vec2 slope = 6.0 * f * ( 1.0 - f ) * vec2( mix( b - a, d - c, u.y ), high - low );
  return vec3( mix( low, high, u.y ) - 0.5, slope );
}

float terrainFootprint( vec2 p ) {
  return max( length( dFdx( p ) ), length( dFdy( p ) ) );
}

// Attenuate each octave before its lattice cells shrink below two pixels.
// Derivatives are with respect to the input p, at a fixed pixel footprint.
vec3 terrainFbmGradient( vec2 p, float footprint ) {
  vec3 result = vec3( 0.0 );
  float amplitude = 0.5;
  float frequency = 1.0;
  for ( int i = 0; i < 3; i++ ) {
    float fade = 1.0 - smoothstep( 0.16, 0.5, footprint * frequency );
    result += amplitude * fade * vec3( 1.0, frequency, frequency ) * terrainSample( p );
    p = p * 2.13 + 11.7;
    amplitude *= 0.5;
    frequency *= 2.13;
  }
  return result;
}

float terrainFbm( vec2 p ) {
  return terrainFbmGradient( p, 0.0 ).x;
}

// Broaden a subpixel cut and reduce its coverage. The zero crossings must
// stay fixed at every zoom, including inside a moving pulse.
float planetCrackField( vec2 p, float footprint, float softness ) {
  float f = terrainFbm( p * ${CRACK_SCALE} );
  float spread = 1.0 + min( 3.0, footprint * 12.0 );
  float line = clamp( 1.0 - abs( f ) * 64.0 / spread, 0.0, 1.0 );
  return smoothstep( 0.0, softness, line * line ) / spread;
}`;

// Three supplies normalMatrix per draw. The field rotates with each mesh,
// including the menu's spin and the tangent frame of each slab.
export const TERRAIN_NORMAL_GLSL = /* glsl */ `
uniform mat3 normalMatrix;
vec3 terrainNormal( vec3 n, vec2 slope ) {
  vec3 tilt = normalMatrix * vec3( slope.x, 0.0, slope.y );
  return normalize( n - ( tilt - n * dot( tilt, n ) ) );
}`;
