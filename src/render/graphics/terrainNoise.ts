/**
 * The planet's shared procedural noise field (value noise, 3 FBM octaves, and
 * its exact analytic gradient), inlined verbatim into the tile/ground shaders;
 * one exported string keeps the JS test port from drifting from the GLSL.
 * `planetCrackField` is a thresholded FBM whose zero-crossings are the crack
 * lines (single octave stack — cheap under software GL).
 */
export const TERRAIN_NOISE_GLSL = `
float terrainHash( vec2 p ) {
	return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}
float terrainValueNoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	vec2 u = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( terrainHash( i ), terrainHash( i + vec2( 1.0, 0.0 ) ), u.x ),
		mix( terrainHash( i + vec2( 0.0, 1.0 ) ), terrainHash( i + vec2( 1.0, 1.0 ) ), u.x ),
		u.y
	) - 0.5;
}
float terrainFbm( vec2 p ) {
	float v = 0.0;
	float a = 0.5;
	for ( int i = 0; i < 3; i++ ) {
		v += a * terrainValueNoise( p );
		p = p * 2.13 + 11.7;
		a *= 0.5;
	}
	return v;
}
vec3 terrainFbmGradient( vec2 p ) {
	vec2 g = vec2( 0.0 );
	float a = 0.5;
	float s = 1.0;
	vec2 q = p;
	for ( int i = 0; i < 3; i++ ) {
		vec2 ic = floor( q );
		vec2 fc = fract( q );
		vec2 uc = fc * fc * ( 3.0 - 2.0 * fc );
		vec2 du = 6.0 * fc * ( 1.0 - fc );
		float c00 = terrainHash( ic );
		float c10 = terrainHash( ic + vec2( 1.0, 0.0 ) );
		float c01 = terrainHash( ic + vec2( 0.0, 1.0 ) );
		float c11 = terrainHash( ic + vec2( 1.0, 1.0 ) );
		g += a * s * du * vec2(
			( c10 - c00 ) * ( 1.0 - uc.y ) + ( c11 - c01 ) * uc.y,
			( c01 - c00 ) * ( 1.0 - uc.x ) + ( c11 - c10 ) * uc.x
		);
		q = q * 2.13 + 11.7;
		a *= 0.5;
		s *= 2.13;
	}
	return vec3( g.x, 0.0, g.y );
}
float planetCrackField( vec2 p ) {
	float f = terrainFbm( p );
	float line = clamp( 1.0 - abs( f ) * 64.0, 0.0, 1.0 );
	return line * line;
}`;
