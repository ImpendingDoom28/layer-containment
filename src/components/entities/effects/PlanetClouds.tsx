import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  Color,
  DoubleSide,
  Mesh,
  MeshDepthMaterial,
  ShaderMaterial,
  SphereGeometry,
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

// The cloud layer's radius in planet-radius units: a thin shell just above
// the planet (1.03 ≈ 12 units over the pole on the default board) and well
// inside the atmosphere shell (1.2). Low enough that the board camera — which
// sits 5–15 units above the pole — looks DOWN through the deck when zoomed
// out (the clouds read as a weather layer between the camera and the board),
// and close enough to the surface that their shadows land on the tiles.
// Exported so `Light.tsx` can keep the key light above the shell top on large
// boards (the light sits inside the shell otherwise and casts no cloud shadow).
export const CLOUD_SHELL_RADIUS_FACTOR = 1.03;
const CLOUD_SEGMENTS = 96;

// Cloud tint: a soft cool white with a hint of the sky's cyan, so the layer
// reads as sunlit vapor against the dark regolith rather than a gray wash.
const CLOUD_COLOR = "#e2ecef";

// Coverage knobs, in noise-field units. The field is a 4-octave FBM in
// [-0.5, 0.5]; `uCoverage` shifts it up (higher = fewer, thinner clouds) and
// `uSharpness` hardens the edges (higher = fluffier, lower = wispier). The
// coverage sits high enough that the planet carries distinct weather systems
// with clear ground between them — not a near-opaque overcast — so the board
// reads through the gaps and the shadow falls in patches, not a uniform wash.
const CLOUD_COVERAGE = 0.07;
const CLOUD_SHARPNESS = 1.35;
const CLOUD_MAX_ALPHA = 0.85;

// The field is sampled on the fragment's local direction scaled by this. The
// board spans ~0.025 rad of the sphere, so ~14 keeps a few big weather systems
// across the disc (readable from the title pose) while still giving the deck
// real structure over the board (the shadow reads as cloud shapes, not a
// uniform wash).
const CLOUD_NOISE_SCALE = 14.0;

// Drift speed in noise-field units per second: the sample point slides along
// the field's X axis, so the clouds crawl across the planet instead of moving
// rigidly with it.
const CLOUD_DRIFT_SPEED = 0.05;

// The shadow cut: the depth pass discards fragments below this density, so
// the cast shadow reads as the cloud's dense body instead of its wide, thin
// fringe — a softer patch of shade rather than a hard dark silhouette.
const CLOUD_SHADOW_CUTOFF = 0.45;

// The rim fade: cloud alpha dissolves as the fragment's surface normal turns
// edge-on to the camera (the shell's silhouette), so the limb reads as a soft
// cloud rim melting into the atmosphere instead of a hard 96-gon ring.
const RIM_FADE_START = 0.0;
const RIM_FADE_END = 0.22;

// Shared 3D FBM field: value noise on the unit direction (no azimuth/elevation
// projection, so there is no pole singularity — the radial streak an equirect
// field shows at the title pose). 4 octaves, one more than the terrain's 3, so
// the cloud shapes carry finer detail than the ground. Inlined into both the
// visible and the depth shader so the clouds and their shadows stay in phase.
const CLOUD_NOISE_GLSL = /* glsl */ `
float cloudHash3( vec3 p ) {
  return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453123 );
}
float cloudValueNoise3( vec3 p ) {
  vec3 i = floor( p );
  vec3 f = fract( p );
  vec3 u = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix(
      mix( cloudHash3( i ), cloudHash3( i + vec3( 1.0, 0.0, 0.0 ) ), u.x ),
      mix( cloudHash3( i + vec3( 0.0, 1.0, 0.0 ) ), cloudHash3( i + vec3( 1.0, 1.0, 0.0 ) ), u.x ),
      u.y
    ),
    mix(
      mix( cloudHash3( i + vec3( 0.0, 0.0, 1.0 ) ), cloudHash3( i + vec3( 1.0, 0.0, 1.0 ) ), u.x ),
      mix( cloudHash3( i + vec3( 0.0, 1.0, 1.0 ) ), cloudHash3( i + vec3( 1.0, 1.0, 1.0 ) ), u.x ),
      u.y
    ),
    u.z
  ) - 0.5;
}
float cloudFbm3( vec3 p ) {
  float v = 0.0;
  float a = 0.5;
  for ( int i = 0; i < 4; i++ ) {
    v += a * cloudValueNoise3( p );
    p = p * 2.13 + 11.7;
    a *= 0.5;
  }
  return v;
}
`;

// The field coordinate: the fragment's local direction (the sphere is centered
// on the planet, so the local position normalized IS the direction from the
// planet's center) scaled into the noise, with the drift sliding the sample
// along X. Shared by both shaders — the visible layer and the depth pass
// sample the identical field, so a cloud and its shadow never drift apart.
const CLOUD_FIELD_GLSL = /* glsl */ `
uniform float uNoiseScale;
uniform float uDrift;

float cloudDensityAt( vec3 localDir ) {
  return cloudFbm3( localDir * uNoiseScale + vec3( uDrift, 0.0, 0.0 ) );
}
`;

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

  float alpha = density * uMaxAlpha * rimFade;
  if ( alpha <= 0.001 ) discard;

  gl_FragColor = vec4( uCloudColor, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// The depth pass's fragment body: the same field, but the fragment only
// survives above the shadow cut, so the shadow map records the cloud's body
// and the planet's `receiveShadow` surfaces darken exactly under it. The rim
// fade is view-dependent and does NOT apply here — the shadow is the cloud's
// true footprint from the key light, not from the camera.
const CLOUD_DEPTH_FRAGMENT_INJECT = /* glsl */ `
uniform float uCoverage;
uniform float uSharpness;

varying vec3 vLocalDir;

${CLOUD_NOISE_GLSL}
${CLOUD_FIELD_GLSL}
`;

/**
 * The planet's cloud layer: a translucent noise shell just above the surface
 * whose FBM field crawls sideways (drift) so the weather reads as living, and
 * a `customDepthMaterial` on the same mesh that discards the wispy fringe, so
 * the scene's real-time shadow map (the key light in `Light.tsx`) drops the
 * clouds' shadows onto the planet below — the ground and tiles already
 * `receiveShadow`, so the shadow lands on the board for free. The visible
 * layer keeps its soft alpha and a grazing-angle rim fade; the shadow carries
 * the field's crisp shape.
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
        },
        vertexShader: CLOUDS_VERTEX_SHADER,
        fragmentShader: CLOUDS_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: 0, // FrontSide: the far wall (behind the planet) never blends.
        // The shadow pass would otherwise flip FrontSide to BackSide (three.js
        // `WebGLShadowMap`), culling the overhead wall the light sees. DoubleSide
        // records the whole shell — the planet body occludes the far wall in the
        // depth map, so only the cloud body above the board lands as shadow.
        shadowSide: DoubleSide,
      }),
    []
  );

  // The drift uniform lives in one object both shaders read by reference, so
  // the frame loop mutates a single value and the clouds and their shadow
  // stay in phase without a re-render.
  const driftUniform = useMemo(() => ({ value: 0 }), []);

  // The shadow caster: a depth material whose fragment body runs the same
  // field and discards the fringe. `customProgramCacheKey` keeps three.js
  // from reusing a plain depth program for it.
  const depthMaterial = useMemo(() => {
    const depth = new MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => {
      shader.uniforms["uCoverage"] = { value: CLOUD_COVERAGE };
      shader.uniforms["uSharpness"] = { value: CLOUD_SHARPNESS };
      shader.uniforms["uNoiseScale"] = { value: CLOUD_NOISE_SCALE };
      shader.uniforms["uDrift"] = driftUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vLocalDir;"
        )
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nvLocalDir = normalize( position );"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\n${CLOUD_DEPTH_FRAGMENT_INJECT}`
        )
        .replace(
          "vec4 diffuseColor = vec4( 1.0 );",
          `float cloudDensity = smoothstep( uCoverage, uCoverage + uSharpness * 0.5, cloudDensityAt( vLocalDir ) );
if ( cloudDensity < ${CLOUD_SHADOW_CUTOFF.toFixed(2)} ) discard;
vec4 diffuseColor = vec4( 1.0 );`
        );
    };
    depth.customProgramCacheKey = () => "planet-clouds-depth";
    return depth;
  }, [driftUniform]);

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
  useLayoutEffect(() => {
    return () => {
      depthMaterial.dispose();
    };
  }, [depthMaterial]);

  // The drift is a shader uniform mutated in the frame loop (no React state):
  // the visible layer reads `material.uniforms.uDrift`, the depth pass reads
  // the shared `driftUniform` — one write keeps both in phase.
  const meshRef = useRef<Mesh>(null);
  useFrame((state) => {
    const drift = state.clock.elapsedTime * CLOUD_DRIFT_SPEED;
    driftUniform.value = drift;
    (material.uniforms["uDrift"].value as number) = drift;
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
      castShadow
      customDepthMaterial={depthMaterial}
    />
  );
});

PlanetClouds.displayName = "PlanetClouds";
