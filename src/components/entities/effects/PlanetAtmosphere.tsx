import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";
import { freezeSubtree } from "../../../utils/freezeSubtree";

// The shell's radius in planet-radius units. Thin enough to stay a "skin" on
// the planet, but thick enough (32 units on the default board) that the title
// pose — which floats far outside the shell — reads the atmosphere as a real
// halo: the grazing chords around the limb are long, so the rim glows as a
// wide band instead of a hairline, and the disc carries a faint veil that
// lifts as the camera dives through the shell. The board/menu cameras sit a
// few units above the pole, well inside the shell, so they see clear air in
// front and haze only toward the horizon.
const SHELL_RADIUS_FACTOR = 1.08;
const SHELL_SEGMENTS = 96;

// The haze's color: the scene's horizon-haze teal, the same tint the fog
// carried, so the atmosphere reads as the same green aura — just attached to
// the planet instead of to the camera's distance.
const HAZE_COLOR = "#1d4e5c";

// Optical density in world units per unit of chord: tuned so a grazing ray
// (the far horizon) saturates into a solid band while short chords (looking
// down at the board) stay nearly clear. Halved from the original 0.0055 so the
// haze reads softer across the whole scene — the disc veil and the limb band
// stay visible, but the horizon band no longer washes the board out.
const HAZE_DENSITY = 0.00275;

// Density multiplier applied while the camera sits outside the shell (the
// title pose). From outside, the frontal chord is only the thin shell gap
// (~32 units), which at the base density would carry a barely-visible veil;
// the boost makes the atmosphere read as a real layer wrapping the planet's
// front.
const OUTSIDE_DENSITY_BOOST = 4.0;

// How far past the shell boundary (in world units) the outside boost fades in
// and out, so crossing the shell never pops.
const OUTSIDE_BLEND_RANGE = 24.0;

// Density multiplier applied while the camera is high above the board (the
// title pose and the early dive). From inside the shell the frontal chord is
// short (camera to the surface below), so without this boost the descent
// would show a crisp surface from the moment the camera crosses the shell —
// no atmosphere at all. The boost keeps the air thick while the camera is
// high and fades out low over the board, so the dive reads as breaking
// through the haze into clear air.
const DESCENT_DENSITY_BOOST = 3.0;

// Altitude band (above the surface, in world units) over which the descent
// boost ramps: zero at the low end (the board's camera stays crisp), full
// strength at the high end (the title pose and the early dive).
const DESCENT_FADE_START = 20.0;
const DESCENT_FADE_END = 150.0;

const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uHazeColor;
uniform float uDensity;
uniform float uOutsideBoost;
uniform float uOutsideBlendRange;
uniform float uDescentBoost;
uniform float uDescentFadeStart;
uniform float uDescentFadeEnd;
uniform float uShellRadius;
uniform float uPlanetRadius;
uniform vec3 uPlanetCenter;

varying vec3 vWorldPos;

void main() {
  vec3 rayDir = normalize(vWorldPos - cameraPosition);

  // Intersect the ray with the shell sphere: the entry and exit points bound
  // the atmosphere the view travels through. The fragment sits on the shell's
  // far wall (BackSide), so from inside the shell the chord to the fragment is
  // the full path through the air — clear near the camera, dense where the
  // chord grazes the limb.
  vec3 oc = cameraPosition - uPlanetCenter;
  float b = dot(oc, rayDir);
  float c = dot(oc, oc) - uShellRadius * uShellRadius;
  float discriminant = b * b - c;
  if (discriminant < 0.0) discard;
  float root = sqrt(discriminant);
  float tNear = -b - root;
  float tFar = -b + root;

  // The planet body blocks the ray: the atmosphere behind the surface never
  // shows (the shell fragment there is occluded by depth anyway, but the
  // chord must not count the far side of the planet either).
  vec3 op = cameraPosition - uPlanetCenter;
  float pb = dot(op, rayDir);
  float pc = dot(op, op) - uPlanetRadius * uPlanetRadius;
  float pd = pb * pb - pc;
  float tPlanet = 1e9;
  if (pd >= 0.0) {
    float proot = sqrt(pd);
    float t0 = -pb - proot;
    float t1 = -pb + proot;
    if (t0 > 0.0) tPlanet = t0;
    else if (t1 > 0.0) tPlanet = t1; // camera inside the planet body
  }

  float chord = min(tFar, tPlanet) - max(tNear, 0.0);
  if (chord <= 0.0) discard;

  // View-dependent veil: outside the shell (the title pose) the frontal chord
  // is short, so boost the density while the camera is above the shell and
  // blend it out across the boundary. Inside the shell (the dive) the frontal
  // chord is short too, so a second boost keyed to the camera's altitude
  // keeps the air thick while the camera is high and fades out near the
  // board — the descent breaks through the haze into clear air.
  float camDist = length(cameraPosition - uPlanetCenter);
  float altitude = max(camDist - uPlanetRadius, 0.0);
  float descent = smoothstep(uDescentFadeStart, uDescentFadeEnd, altitude);
  float outside = smoothstep(
    uShellRadius,
    uShellRadius + uOutsideBlendRange,
    camDist
  );
  float density = uDensity
    * (1.0 + (uOutsideBoost - 1.0) * outside)
    * (1.0 + (uDescentBoost - 1.0) * descent);

  // Beer-Lambert: the haze builds exponentially along the chord. Short chords
  // (straight down at the board) stay transparent; long grazing chords (the
  // far horizon, the planet's limb seen from outside) saturate into the full
  // haze color.
  float haze = 1.0 - exp(-density * chord);
  gl_FragColor = vec4(uHazeColor, haze);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * The planet's atmosphere: a thin shell around the sphere whose haze is the
 * scene's green horizon aura, now attached to the planet instead of the
 * camera. The fragment shader integrates the optical depth along the view
 * ray's chord through the shell (Beer-Lambert), so the effect follows real
 * geometry: from inside (the board's camera, the menu's orbit) the air in
 * front stays clear and the haze only builds toward the horizon, while from
 * outside (the title pose) the limb of the planet glows against space. The
 * scene's camera-distance fog is gone — this shell is the haze.
 *
 * Rendered on the shell's back faces with depth testing on: the planet
 * occludes the shell behind it, and only the air between the camera and the
 * horizon shows. Purely view-side — no simulation, raycast-disabled, frozen
 * like the other static planet shells, and covered by the `ShaderReadyGate`
 * pre-compile.
 */
export const PlanetAtmosphere: FC = memo(() => {
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);

  const planetRadius = getPlanetRadius(gridSize, tileSize);

  const geometry = useMemo(() => {
    if (planetRadius <= 0) return null;
    return new SphereGeometry(
      planetRadius * SHELL_RADIUS_FACTOR,
      SHELL_SEGMENTS,
      SHELL_SEGMENTS
    );
  }, [planetRadius]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uHazeColor: { value: new Color(HAZE_COLOR) },
          uDensity: { value: HAZE_DENSITY },
          uOutsideBoost: { value: OUTSIDE_DENSITY_BOOST },
          uOutsideBlendRange: { value: OUTSIDE_BLEND_RANGE },
          uDescentBoost: { value: DESCENT_DENSITY_BOOST },
          uDescentFadeStart: { value: DESCENT_FADE_START },
          uDescentFadeEnd: { value: DESCENT_FADE_END },
          uShellRadius: { value: 1 },
          uPlanetRadius: { value: 1 },
          uPlanetCenter: { value: new Vector3() },
        },
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: BackSide,
      }),
    []
  );

  // The planet's size and center ride the level's grid: the uniforms feed the
  // ray-sphere math in the fragment shader.
  useLayoutEffect(() => {
    if (planetRadius <= 0) return;
    material.uniforms["uShellRadius"].value = planetRadius * SHELL_RADIUS_FACTOR;
    material.uniforms["uPlanetRadius"].value = planetRadius;
    const center = material.uniforms["uPlanetCenter"].value as Vector3;
    center.set(0, getPlanetSphereMeshPositionY(planetRadius), 0);
  }, [planetRadius, material]);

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
  useLayoutEffect(() => {
    if (meshRef.current) freezeSubtree(meshRef.current);
  }, [geometry]);

  if (!geometry) return null;

  return (
    <group name="planet-atmosphere">
      <mesh
        ref={meshRef}
        name="planet-atmosphere-shell"
        geometry={geometry}
        material={material}
        position={[0, getPlanetSphereMeshPositionY(planetRadius), 0]}
        raycast={() => null}
      />
    </group>
  );
});

PlanetAtmosphere.displayName = "PlanetAtmosphere";
