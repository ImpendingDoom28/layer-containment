import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import {
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";

import { useFrame } from "@react-three/fiber";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import {
  introStartedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import {
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";
import { freezeSubtree } from "../../../utils/freezeSubtree";

// The shell's radius in planet-radius units. Thick enough (80 units on the
// default board) that the atmosphere reads as a real layer from every pose:
// the title pose — which floats far outside the shell — sees a wide, soft
// gradient band around the limb (the grazing chords have real length) plus a
// visible veil over the disc's front; the board/menu cameras sit a few units
// above the pole, well inside the shell, so they see clear air in front and
// haze only toward the horizon.
const SHELL_RADIUS_FACTOR = 1.2;
const SHELL_SEGMENTS = 96;

// The haze's color: a desaturated, fog-like teal — close to the sky's own
// tint so the atmosphere reads as soft haze hugging the planet rather than a
// drawn aura. Attached to the planet instead of the camera's distance.
const HAZE_COLOR = "#2a4a52";

// The frontal veil's tint while the camera is high above the board (the title
// pose, the early dive): a soft, low-contrast teal that stays close to the
// haze color so the veil reads as fog wrapping the planet's front, not a
// bright ring.
const VEIL_COLOR = "#3d6b74";

// Upper bound on the haze alpha: the grazing chords around the limb are long
// and would saturate into a solid opaque band that read as a drawn circle
// around the planet; capping them keeps the limb a glow band instead of a
// ring, and the silhouette fade below keeps the band's outer boundary soft.
// Lowered so the veil stays a faint fog rather than a noticeable tint.
const HAZE_MAX_ALPHA = 0.22;

// Optical density in world units per unit of chord: the thick shell gives the
// frontal chords real length, so this single density carries the whole read.
// Lowered well below the previous 0.003 so the veil reads as thin fog over the
// title disc and a faint horizon band from the board, never a wash.
const HAZE_DENSITY = 0.0016;

// Density multiplier applied while the camera is high above the board (the
// title pose, the early dive). The thick shell already gives the frontal
// chords real length; this boost thickens the layer further up high so the
// atmosphere still reads as a wrapping veil, and ramps out low over the board
// so the descent breaks through into clear air. Kept modest so the high-air
// veil stays a soft fog, not a bright band.
const HIGH_AIR_DENSITY_BOOST = 1.35;

// Altitude band (above the surface, in world units) over which the high-air
// boost ramps: zero at the low end (the board's camera stays crisp), full
// strength at the high end (the title pose and the early dive).
const HIGH_AIR_FADE_START = 20.0;
const HIGH_AIR_FADE_END = 150.0;

// The limb halo (the glow in the annulus between the planet's silhouette and
// the shell's edge) is a near-surface cue: it reads as the horizon fog hugging
// the planet. From the title pose it would halo the whole disc, so it fades
// out with altitude and the far view carries the frontal veil alone.
const LIMB_GLOW_FADE_START = 40.0;
const LIMB_GLOW_FADE_END = 160.0;

// How much of the shell's radius (from the planet's center) the haze fades
// over near the shell's silhouette, so the limb band's outer edge blends into
// space instead of ending on a hard circle.
const SHELL_EDGE_FADE = 0.18;

// The menu reveal: the atmosphere stays hidden while the title screen holds,
// then fades in over `MENU_ATMOSPHERE_FADE_SECONDS` as the descent begins —
// the camera enters the shell a couple of seconds into the flight, so the veil
// appears as it breaks through the haze, well before the camera locks in and
// the main menu is revealed.
const MENU_ATMOSPHERE_FADE_SECONDS = 2.5;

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
uniform vec3 uVeilColor;
uniform float uOpacity;
uniform float uDensity;
uniform float uMaxHaze;
uniform float uHighBoost;
uniform float uHighFadeStart;
uniform float uHighFadeEnd;
uniform float uLimbGlowFadeStart;
uniform float uLimbGlowFadeEnd;
uniform float uShellEdgeFade;
uniform float uShellRadius;
uniform float uPlanetRadius;
uniform vec3 uPlanetCenter;

varying vec3 vWorldPos;

void main() {
  vec3 rayDir = normalize(vWorldPos - cameraPosition);

  // Intersect the ray with the shell sphere: the entry and exit points bound
  // the atmosphere the view travels through. The chord is the full path
  // through the air — clear near the camera, dense where the chord grazes the
  // limb.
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

  float camDist = length(cameraPosition - uPlanetCenter);

  // The material renders both shell walls, but the chord is the same for the
  // near and far wall of a given ray, so drawing both would double-blend the
  // haze. From outside the shell the far wall sits behind the planet anyway
  // (occluded over the disc), so keep only the near wall there — it is what
  // paints the veil over the planet's front. From inside the shell the near
  // wall is behind the camera and never rasterizes, so the far wall alone
  // carries the horizon band.
  float tFrag = length(vWorldPos - cameraPosition);
  if (camDist > uShellRadius && tFrag > 0.5 * (tNear + tFar)) discard;

  // View-dependent veil: while the camera is high above the board (the title
  // pose, the early dive) the density is boosted, so the atmosphere reads as
  // a thick layer wrapping the planet's front; the boost ramps out low over
  // the board, so the descent breaks through the haze into clear air and the
  // board's camera sees only the horizon band.
  float altitude = max(camDist - uPlanetRadius, 0.0);
  float high = smoothstep(uHighFadeStart, uHighFadeEnd, altitude);
  float density = uDensity * (1.0 + (uHighBoost - 1.0) * high);

  // The frontal veil brightens with the atmosphere layer (title pose, early
  // dive) so it reads as a visible layer over the planet's front; near the
  // board it falls back to the base horizon-haze tint.
  float layer = high;
  vec3 hazeColor = mix(uHazeColor, uVeilColor, layer);

  // Beer-Lambert: the haze builds exponentially along the chord. Short chords
  // (straight down at the board) stay transparent; long grazing chords (the
  // far horizon, the planet's limb seen from outside) saturate into the full
  // haze color. The alpha is capped so the limb stays a glow band instead of
  // a solid opaque circle.
  //
  // The silhouette fade: fragments whose ray grazes the shell's outer edge
  // (the band's boundary against space) fade out, so the limb's outer edge
  // blends into the sky instead of ending on a hard circle. Keyed off the
  // impact parameter's proximity to the shell radius, not the fragment's own
  // distance (every fragment sits on the shell, so that is constant).
  float impact = length(cross(oc, rayDir)) / length(rayDir);
  float edgeFade = 1.0 - smoothstep(
    uShellRadius * (1.0 - uShellEdgeFade),
    uShellRadius,
    impact
  );
  // The limb halo (impact parameter past the planet's silhouette, the annulus
  // between the planet's edge and the shell's edge) is a near-surface cue: it
  // reads as the horizon fog hugging the planet. From the title pose it would
  // halo the whole disc, so it fades out with altitude and the far view
  // carries the frontal veil (impact inside the planet's silhouette) alone.
  // The veil itself (impact inside the planet) is never gated — it is the
  // atmosphere layer wrapping the planet's front at every distance.
  float haloMask = smoothstep(
    uPlanetRadius,
    uPlanetRadius * 1.02,
    impact
  );
  float nearSurface = 1.0 - smoothstep(
    uLimbGlowFadeStart,
    uLimbGlowFadeEnd,
    altitude
  );
  float haze =
    min(1.0 - exp(-density * chord), uMaxHaze) *
    edgeFade *
    (1.0 - haloMask * (1.0 - nearSurface));
  // The menu reveal's fade: the whole shell's haze scales with the opacity, so
  // the circle fades in as one layer instead of popping on.
  gl_FragColor = vec4(hazeColor, haze * uOpacity);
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
 * pre-compile. The shell stays hidden while the title screen holds and fades
 * in as the descent begins, so the veil appears while the camera is still
 * entering the atmosphere instead of only after the menu is revealed.
 */
export const PlanetAtmosphere: FC = memo(() => {
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  // The circle shows once the player dismisses the title screen and the
  // descent begins: the camera enters the shell a couple of seconds into the
  // flight, and the fade-in below reveals the effect as it does — before the
  // camera locks in and the main menu appears.
  const introStarted = useMainMenuIntroStore(introStartedSelector);
  // The reveal's progress, animated in the render loop (no re-renders).
  const fadeRef = useRef(0);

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
          uVeilColor: { value: new Color(VEIL_COLOR) },
          uOpacity: { value: 0 },
          uDensity: { value: HAZE_DENSITY },
          uMaxHaze: { value: HAZE_MAX_ALPHA },
          uHighBoost: { value: HIGH_AIR_DENSITY_BOOST },
          uHighFadeStart: { value: HIGH_AIR_FADE_START },
          uHighFadeEnd: { value: HIGH_AIR_FADE_END },
          uLimbGlowFadeStart: { value: LIMB_GLOW_FADE_START },
          uLimbGlowFadeEnd: { value: LIMB_GLOW_FADE_END },
          uShellEdgeFade: { value: SHELL_EDGE_FADE },
          uShellRadius: { value: 1 },
          uPlanetRadius: { value: 1 },
          uPlanetCenter: { value: new Vector3() },
        },
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        // The atmosphere is air between the camera and the scene, so it must
        // draw in front of everything — the planet included. Depth testing
        // would sort the transparent shell behind the planet's disc and
        // discard the frontal veil there (the veil only survived as the limb
        // band around the silhouette). Rendering in front keeps the veil over
        // the disc; the chord math still zeroes the haze where the view does
        // not pass through air (behind the planet, outside the shell).
        depthTest: false,
        side: DoubleSide,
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

  // The fade-in: the opacity ramps 0 -> 1 over `MENU_ATMOSPHERE_FADE_SECONDS`
  // once the descent begins — the title screen stays clean, and the veil
  // appears as the camera breaks through the haze — and the whole shell is
  // hidden while the opacity is zero, so nothing renders (or costs) before the
  // fade completes. The fade rides the shader's `uOpacity` (not the material's
  // own opacity) so the `ShaderReadyGate`'s pre-compile still sees the
  // material as visible.
  useFrame((_state, delta) => {
    const target = introStarted ? 1 : 0;
    const step = delta / MENU_ATMOSPHERE_FADE_SECONDS;
    fadeRef.current = Math.min(
      Math.max(fadeRef.current + (target > fadeRef.current ? step : -step), 0),
      1
    );
    material.uniforms["uOpacity"].value = fadeRef.current;
    const group = meshRef.current?.parent;
    if (group) group.visible = fadeRef.current > 0;
  });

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
