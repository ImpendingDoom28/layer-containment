import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Color,
  BackSide,
  MathUtils,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  tileSizeSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
  KEY_LIGHT_POSITION,
} from "../../../utils/planetSurfaceMapping";
import {
  getSimTime,
  isSimClockRegistered,
} from "../../../core/contexts/simTimeBridge";
import { isSoftwareRenderer } from "../../../core/utils/isSoftwareRenderer";
import {
  CLOUD_COLOR,
  CLOUD_DRIFT_SPEED,
  CLOUD_DRIFT_START,
  CLOUD_EDGE_WIDTH,
  CLOUD_FIELD_GLSL,
  CLOUD_MAX_ALPHA,
  CLOUD_SHADOW_STRENGTH,
  CLOUD_SHELL_RADIUS_FACTOR,
  CLOUD_VIEW_FADE_IN_DISTANCE,
  CLOUD_VIEW_FADE_OUT_DISTANCE,
  cloudFieldUniforms,
  cloudShadowUniforms,
  configureCloudShadowUniforms,
} from "../../../utils/cloudShadow";

const CLOUD_SEGMENTS = 96;
const VOLUME_TOP = 1.025;

const CLOUDS_VERTEX_SHADER = /* glsl */ `
uniform float uCloudRadius;
varying vec3 vShellPos;
varying float vViewDepth;

void main() {
  vShellPos = position / uCloudRadius;
  vec4 viewPos = modelViewMatrix * vec4( position, 1.0 );
  vViewDepth = -viewPos.z;
  gl_Position = projectionMatrix * viewPos;
}
`;

const CLOUDS_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uCloudColor;
uniform vec3 uCloudLightDir;
uniform vec3 uCloudCamera;
uniform float uCloudPlanetRadius;
uniform float uMaxAlpha;
uniform float uViewFade;
uniform mat4 projectionMatrix;

varying vec3 vShellPos;
varying float vViewDepth;

${CLOUD_FIELD_GLSL}

const float CLOUD_BASE = 0.985;
const float CLOUD_TOP = ${VOLUME_TOP};

vec2 sphereHits( vec3 origin, vec3 ray, float radius ) {
  float alongRay = dot( origin, ray );
  float discriminant = alongRay * alongRay + radius * radius - dot( origin, origin );
  if ( discriminant < 0.0 ) return vec2( 1.0, -1.0 );
  float halfChord = sqrt( discriminant );
  return vec2( -alongRay - halfChord, -alongRay + halfChord );
}

float volumeDensity( vec3 point ) {
  float height = ( length( point ) - CLOUD_BASE ) / ( CLOUD_TOP - CLOUD_BASE );
  if ( height <= 0.0 || height >= 1.0 ) return 0.0;
  float weather = cloudDensityAt( point );
  if ( weather <= 0.0 ) return 0.0;
  // Dense banks grow taller than thin wisps. Break up the ceiling and the
  // underside with noise in all three dimensions so the volume has lobes.
  float edge = 2.0 * height - 1.0;
  float erosion = 0.22 * cloudValueNoise3( cloudWeatherPosition( point ) * 100.0 );
  return max( 0.0, weather - edge * edge + erosion * weather );
}

void main() {
  if ( uViewFade <= 0.001 ) discard;

  vec3 toProxy = vShellPos - uCloudCamera;
  float proxyDistance = length( toProxy );
  vec3 ray = toProxy / proxyDistance;
  vec2 outer = sphereHits( uCloudCamera, ray, CLOUD_TOP );
  vec2 inner = sphereHits( uCloudCamera, ray, CLOUD_BASE );
  vec2 ground = sphereHits( uCloudCamera, ray, uCloudPlanetRadius );
  float start = max( 0.0, outer.x );
  float end = outer.y;

  // From below, the cloud segment begins on exiting its inner boundary.
  // From above, stop at that boundary and let the planet occlude the far side.
  if ( inner.x <= inner.y ) {
    if ( inner.x > start ) end = min( end, inner.x );
    else start = max( start, inner.y );
  }
  if ( ground.x > 0.0 && ground.x <= ground.y ) end = min( end, ground.x );
  if ( end <= start ) discard;

  // Grazing rays cross a much longer stretch of the band. Keep their steps
  // short and stagger neighboring pixels to soften the remaining sample bands.
  int steps = int( clamp( ceil( ( end - start ) / 0.0045 ), 8.0, float( MAX_CLOUD_STEPS ) ) );
  float stepSize = ( end - start ) / float( steps );
  float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float transmittance = 1.0;
  float firstHit = end;
  vec3 color = vec3( 0.0 );

  for ( int i = 0; i < MAX_CLOUD_STEPS; i++ ) {
    if ( i >= steps ) break;
    float distanceAlongRay = start + ( float( i ) + mix( 0.15, 0.85, jitter ) ) * stepSize;
    vec3 point = uCloudCamera + ray * distanceAlongRay;
    float density = volumeDensity( point );
    if ( density < 0.003 ) continue;

    float sampleAlpha = 1.0 - exp( -105.0 * density * stepSize );
    float towardLight = volumeDensity( point + uCloudLightDir * 0.009 );
    float daylight = smoothstep( -0.2, 0.45, dot( normalize( point ), uCloudLightDir ) );
    float sunlight = daylight * exp( -2.6 * towardLight );
    vec3 tint = mix( vec3( 0.36, 0.48, 0.65 ), vec3( 1.28, 1.22, 1.15 ), sunlight );
    color += transmittance * sampleAlpha * tint;
    transmittance *= 1.0 - sampleAlpha;
    firstHit = min( firstHit, distanceAlongRay );
    if ( transmittance < 0.015 ) break;
  }

  float opacity = 1.0 - transmittance;
  float alpha = opacity * uMaxAlpha * uViewFade;
  if ( outer.x > 0.0 ) {
    float facing = abs( dot( normalize( uCloudCamera + ray * outer.x ), ray ) );
    alpha *= smoothstep( 0.08, 0.36, facing );
  }
  if ( alpha <= 0.001 ) discard;

  // The proxy's back face covers the volume even from inside. Depth-test at
  // the first cloud sample so foreground scene geometry can occlude it.
  float eyeDepth = max( 0.001, vViewDepth * firstHit / proxyDistance );
  float clipZ = projectionMatrix[2][2] * -eyeDepth + projectionMatrix[3][2];
  gl_FragDepth = clamp( 0.5 + 0.5 * clipZ / eyeDepth, 0.0, 1.0 );

  gl_FragColor = vec4( uCloudColor * color / opacity, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * The cloud volume and the board's analytical shadows share a weather field.
 * The render mesh covers the volume from either side of the cloud layer.
 */
type PlanetCloudsProps = {
  flyThrough?: boolean;
};

export const PlanetClouds: FC<PlanetCloudsProps> = memo(({ flyThrough = false }) => {
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);

  const planetRadius = getPlanetRadius(gridSize, tileSize);

  // Off until the level store is populated (gridSize 0 would give a
  // degenerate, zero-size sphere).
  const ready = planetRadius > 0;

  const geometry = useMemo(() => {
    if (!ready) return null;
    return new SphereGeometry(
      planetRadius * CLOUD_SHELL_RADIUS_FACTOR * VOLUME_TOP,
      CLOUD_SEGMENTS,
      CLOUD_SEGMENTS
    );
  }, [ready, planetRadius]);

  // The visible layer's camera-proximity fade: written from the camera's
  // distance to the shell top each frame (see CLOUD_VIEW_FADE_*). The
  // analytical shade does not read it, so the board keeps its cloud shade at
  // any camera height.
  const viewFadeUniform = useMemo(() => ({ value: 1 }), []);
  const cameraUniform = useMemo(() => ({ value: new Vector3() }), []);
  const shellRadius = planetRadius * CLOUD_SHELL_RADIUS_FACTOR;

  const material = useMemo(
    () =>
      new ShaderMaterial({
        defines: { MAX_CLOUD_STEPS: isSoftwareRenderer() ? 16 : 40 },
        uniforms: {
          uCloudColor: { value: new Color(CLOUD_COLOR) },
          uCloudLightDir: cloudShadowUniforms.uCloudLightDir,
          uCloudCamera: cameraUniform,
          uCloudRadius: { value: shellRadius },
          uCloudPlanetRadius: { value: 1 / CLOUD_SHELL_RADIUS_FACTOR },
          ...cloudFieldUniforms,
          uCloudEdgeWidth: { value: CLOUD_EDGE_WIDTH },
          uMaxAlpha: { value: CLOUD_MAX_ALPHA },
          uViewFade: viewFadeUniform,
        },
        vertexShader: CLOUDS_VERTEX_SHADER,
        fragmentShader: CLOUDS_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: BackSide,
      }),
    [cameraUniform, shellRadius, viewFadeUniform]
  );

  // The analytical shade's on/off gate: the shell writes the shared strength
  // (and the per-board scalars) into the module-singleton uniforms while it is
  // mounted, and clears the strength on unmount — the scenes without the shell
  // (the editor) keep it at 0 and their surfaces are untouched.
  useLayoutEffect(() => {
    if (!ready) return;
    configureCloudShadowUniforms(planetRadius);
    cloudShadowUniforms.uCloudShadowStrength.value = CLOUD_SHADOW_STRENGTH;
    return () => {
      cloudShadowUniforms.uCloudShadowStrength.value = 0;
    };
  }, [ready, planetRadius]);

  useLayoutEffect(() => {
    return () => {
      geometry?.dispose();
    };
  }, [geometry]);
  useLayoutEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  const meshRef = useRef<Mesh>(null);
  const cameraInShell = useMemo(() => new Vector3(), []);
  useFrame((state) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.updateWorldMatrix(true, false);
    const worldToLocal = cloudShadowUniforms.uCloudWorldToLocal.value;
    worldToLocal.copy(mesh.matrixWorld).invert();
    cloudShadowUniforms.uCloudLightDir.value
      .set(...KEY_LIGHT_POSITION)
      .transformDirection(worldToLocal);

    const time = isSimClockRegistered() ? getSimTime() : state.clock.elapsedTime;
    const angle = CLOUD_DRIFT_START + time * CLOUD_DRIFT_SPEED;
    cloudFieldUniforms.uCloudDriftRotation.value.set(
      Math.cos(angle),
      Math.sin(angle)
    );

    state.camera.getWorldPosition(cameraInShell).applyMatrix4(worldToLocal);
    cameraUniform.value.copy(cameraInShell).divideScalar(shellRadius);
    if (flyThrough) {
      viewFadeUniform.value = 1;
      return;
    }

    // The gameplay camera fades the layer as it approaches the board's pole.
    cameraInShell.y -= shellRadius;
    viewFadeUniform.value = MathUtils.smoothstep(
      cameraInShell.length(),
      CLOUD_VIEW_FADE_OUT_DISTANCE,
      CLOUD_VIEW_FADE_IN_DISTANCE
    );
  });

  if (!ready || !geometry) return null;

  return (
    <mesh
      ref={meshRef}
      name="planet-clouds"
      geometry={geometry}
      material={material}
      position={[0, getPlanetSphereMeshPositionY(planetRadius), 0]}
      raycast={() => null}
    />
  );
});

PlanetClouds.displayName = "PlanetClouds";
