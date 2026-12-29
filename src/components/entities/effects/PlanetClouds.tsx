import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Color,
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
} from "../../../utils/planetSurfaceMapping";
import {
  getSimTime,
  isSimClockRegistered,
} from "../../../core/contexts/simTimeBridge";
import {
  CLOUD_COLOR,
  CLOUD_COVERAGE,
  CLOUD_DRIFT_SPEED,
  CLOUD_FIELD_GLSL,
  CLOUD_MAX_ALPHA,
  CLOUD_NOISE_GLSL,
  CLOUD_NOISE_SCALE,
  CLOUD_SHADOW_STRENGTH,
  CLOUD_SHARPNESS,
  CLOUD_SHELL_RADIUS_FACTOR,
  CLOUD_VIEW_FADE_IN_DISTANCE,
  CLOUD_VIEW_FADE_OUT_DISTANCE,
  RIM_FADE_END,
  RIM_FADE_START,
  cloudShadowUniforms,
  configureCloudShadowUniforms,
} from "../../../utils/cloudShadow";

const CLOUD_SEGMENTS = 96;

const CLOUDS_VERTEX_SHADER = /* glsl */ `
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vLocalDir = normalize(position);
  vWorldNormal = normalize( mat3( modelMatrix ) * vLocalDir );
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const CLOUDS_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uCloudColor;
uniform float uCoverage;
uniform float uSharpness;
uniform float uMaxAlpha;
uniform float uRimFadeStart;
uniform float uRimFadeEnd;
uniform float uViewFade;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${CLOUD_NOISE_GLSL}
${CLOUD_FIELD_GLSL}

void main() {
  float f = cloudDensityAt( vLocalDir );
  // Coverage shifts the field and the smoothstep sharpness carves the cloud
  // shapes out of it: soft edges where the field hugs the threshold, hard
  // fluff where it does not.
  float density = smoothstep( uCoverage, uCoverage + uSharpness * 0.5, f );

  // The rim fade: as the surface turns edge-on to the camera (the shell's
  // silhouette), dissolve the alpha so the limb melts into the atmosphere
  // instead of ending on a hard geometric ring.
  vec3 viewDir = normalize( vWorldPos - cameraPosition );
  float facing = abs( dot( vWorldNormal, viewDir ) );
  float rimFade = smoothstep( uRimFadeStart, uRimFadeEnd, facing );

  float alpha = density * uMaxAlpha * rimFade * uViewFade;
  if ( alpha <= 0.001 ) discard;

  gl_FragColor = vec4( uCloudColor, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * The planet's cloud layer: a translucent noise shell just above the surface
 * whose FBM field crawls sideways (drift) so the weather reads as living. The
 * visible layer keeps its soft alpha and a grazing-angle rim fade, and fades
 * out as the game camera approaches the shell top (the play area stays clear).
 *
 * The clouds' shade on the board is ANALYTICAL, not a shadow map: the ground,
 * tile and path materials sample the same field along the key-light direction
 * (see `cloudShadow.ts`) and darken under the cloud body, so the shade is the
 * cloud's true footprint and works even where the scene's shadow pass is
 * auto-disabled (software renderers). The shell writes the shared drift and
 * the shade's on/off gate into the module-singleton uniforms every frame.
 *
 * The shell rides the planet's transform (mounted inside the menu's `PlanetSpin`
 * group), so the clouds and their shadows stay glued to the world. Purely
 * view-side — no simulation, raycast-disabled.
 */
export const PlanetClouds: FC = memo(() => {
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);

  const planetRadius = getPlanetRadius(gridSize, tileSize);

  // Off until the level store is populated (gridSize 0 would give a
  // degenerate, zero-size sphere).
  const ready = planetRadius > 0;

  const geometry = useMemo(() => {
    if (!ready) return null;
    return new SphereGeometry(
      planetRadius * CLOUD_SHELL_RADIUS_FACTOR,
      CLOUD_SEGMENTS,
      CLOUD_SEGMENTS
    );
  }, [ready, planetRadius]);

  // The visible layer's camera-proximity fade: written from the camera's
  // distance to the shell top each frame (see CLOUD_VIEW_FADE_*). The
  // analytical shade does not read it, so the board keeps its cloud shade at
  // any camera height.
  const viewFadeUniform = useMemo(() => ({ value: 1 }), []);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uCloudColor: { value: new Color(CLOUD_COLOR) },
          uCoverage: { value: CLOUD_COVERAGE },
          uSharpness: { value: CLOUD_SHARPNESS },
          uMaxAlpha: { value: CLOUD_MAX_ALPHA },
          uNoiseScale: { value: CLOUD_NOISE_SCALE },
          uDrift: { value: 0 },
          uRimFadeStart: { value: RIM_FADE_START },
          uRimFadeEnd: { value: RIM_FADE_END },
          uViewFade: viewFadeUniform,
        },
        vertexShader: CLOUDS_VERTEX_SHADER,
        fragmentShader: CLOUDS_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: 0, // FrontSide: the far wall (behind the planet) never blends.
      }),
    []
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

  // The drift is a shader uniform mutated in the frame loop (no React state):
  // the visible layer reads `material.uniforms.uDrift`, the analytical shade
  // reads the shared `cloudShadowUniforms.uCloudDrift` — one write keeps both
  // in phase. In a session the clock is the sim time (via the `simTimeBridge`):
  // the weather freezes on pause and dilates with slow-mo like the rest of the
  // simulation. Outside a session (the menu) the bridge is unregistered and the
  // wall clock drives the drift instead, so the clouds keep crawling there.
  const meshRef = useRef<Mesh>(null);
  const shellTopRef = useRef(new Vector3());
  useFrame((state) => {
    const time = isSimClockRegistered() ? getSimTime() : state.clock.elapsedTime;
    const drift = time * CLOUD_DRIFT_SPEED;
    cloudShadowUniforms.uCloudDrift.value = drift;
    (material.uniforms["uDrift"].value as number) = drift;

    // Camera-proximity fade: measure the camera's distance to the shell's top
    // (the point of the sphere nearest the camera side), so both the game rig
    // (a few units from the shell) and the menu's title pose (~385 units up)
    // fade correctly regardless of orbit position.
    const shellTop = shellTopRef.current.set(
      0,
      getPlanetSphereMeshPositionY(planetRadius) +
        planetRadius * CLOUD_SHELL_RADIUS_FACTOR,
      0
    );
    const viewFade = MathUtils.smoothstep(
      state.camera.position.distanceTo(shellTop),
      CLOUD_VIEW_FADE_OUT_DISTANCE,
      CLOUD_VIEW_FADE_IN_DISTANCE
    );
    viewFadeUniform.value = viewFade;
    (material.uniforms["uViewFade"].value as number) = viewFade;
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
