import { FC, memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BackSide,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  ShaderMaterial,
  SphereGeometry,
} from "three";
import type { Group } from "three";

import {
  introFinishedSelector,
  useMainMenuIntroStore,
} from "../../../app/stores/useMainMenuIntroStore";
import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";

const SKYBOX_RADIUS = 100;
// The main menu's title pose floats the camera far above the planet (the
// whole sphere is framed, ~600+ units out). The skybox is a fixed-radius
// sphere at the origin, so from that distance the camera would sit outside it
// and the gradient would vanish (and the stars, which depth-test, would fall
// behind the camera). The sky sphere therefore scales with the camera's
// distance from the origin, staying a few units beyond the camera at every
// pose. The star field keeps its own fixed radius and scales by the same
// factor, so the stars stay proportionally placed around the sky.
const SKYBOX_MIN_SCALE = 1;
const SKYBOX_MARGIN = 8;
// Star sizes are in *pixels* (scaled by the device pixel ratio), not world
// units: the sky is at infinity, so a world-space size divided by the view
// distance computes to a fraction of a pixel at every camera pose (the old
// 0.04–0.16 unit sizes were ~0.2px in-game and ~0.1px from the title pose —
// the stars never rendered at all). Pixel sizes keep them crisp at any
// distance; the distribution skews small with a few bright ones.
const STAR_MIN_PX = 0.8;
const STAR_MAX_PX = 3.2;
const STAR_DRIFT_SPEED = 0.006;
const TINT_GREEN_FRACTION = 0.35;
const HORIZON_TINT_MIX = 0.00625;
const SKY_TINT_MIX = 0.00875;
// The intro gate's fade: the horizon band ramps back in over the same seconds
// the atmosphere's reveal used to use (`MENU_ATMOSPHERE_FADE_SECONDS` in
// `PlanetAtmosphere` — the atmosphere is now always on, so this is just the
// shared timing knob for the band's ramp-in after the flight lands).
const SKY_HORIZON_FADE_SECONDS = 2.5;

// Shared across every Skybox instance — the geometry never varies per mount.
const skyGeometry = new SphereGeometry(SKYBOX_RADIUS, 32, 32);

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vDirection;

void main() {
  vDirection = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uOverheadColor;
uniform vec3 uHorizonColor;
uniform vec3 uTintColor;
uniform vec3 uSpaceColor;
uniform float uSpaceMix;

varying vec3 vDirection;

void main() {
  float horizonFactor = pow(1.0 - clamp(vDirection.y, 0.0, 1.0), 2.5);
  vec3 color = mix(uOverheadColor, uHorizonColor, horizonFactor);
  color = mix(color, uTintColor, horizonFactor * ${SKY_TINT_MIX});
  // Below the horizon is open space, not sky: the planet itself blocks those
  // directions from every board-level pose, but the title pose looks straight
  // down past the planet's limb, where the background must read as black space
  // (with stars) instead of the horizon band. The fade starts right at the
  // horizon line, so the in-game sky keeps its bright rim.
  float belowFactor = smoothstep(0.0, 0.3, -vDirection.y);
  color = mix(color, uSpaceColor, belowFactor);
  // The intro gate: the title pose frames the whole planet against black space,
  // but the horizon band (a ring around the sphere's equator) still reads as a
  // bright arc at the left/right screen edges. During the intro the band is
  // mixed fully to space black; uSpaceMix ramps it back in once the flight
  // lands (driven in the useFrame below), so the in-game sky keeps its rim.
  color = mix(color, uSpaceColor, uSpaceMix);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const STAR_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;

attribute float aSize;
attribute float aIntensity;
attribute float aPhase;
attribute float aDrift;

varying float vAlpha;

void main() {
  float driftAngle = uTime * ${STAR_DRIFT_SPEED} * aDrift;
  float c = cos(driftAngle);
  float s = sin(driftAngle);
  vec3 drifted = vec3(
    c * position.x - s * position.z,
    position.y,
    s * position.x + c * position.z
  );

  vec4 mvPosition = modelViewMatrix * vec4(drifted, 1.0);
  float twinkle = 0.72 + 0.28 * sin(uTime * (0.8 + aDrift) + aPhase);
  vAlpha = aIntensity * twinkle;
  gl_PointSize = aSize * uPixelRatio;
  gl_Position = projectionMatrix * mvPosition;
  // Background depth: the star sphere is centred on the origin and scales with
  // the camera's distance, so during the intro flight its stars can land in
  // front of the planet along the view ray. Pinning the depth to the far plane
  // (z = w) keeps every star behind all scene geometry — the depth test still
  // hides stars behind the terrain, but no star can draw over the planet.
  gl_Position.z = gl_Position.w;
}
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;

varying float vAlpha;

void main() {
  float distanceFromCenter = length(gl_PointCoord - vec2(0.5));
  float falloff = 1.0 - smoothstep(0.05, 0.5, distanceFromCenter);
  gl_FragColor = vec4(uColor, vAlpha * falloff);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

type SkyboxProps = {
  starCount?: number;
  baseColor?: string;
  starColor?: string;
  tintColor?: string;
  /**
   * Gates the sky's horizon band behind the main-menu intro: while the intro
   * is running (title screen + descent flight) the band is mixed fully to
   * space black, and fades back in once the flight lands. Opt-in, because the
   * game scene and the editor share this Skybox but never run the intro — a
   * global store read would leave their skies black forever.
   */
  introGate?: boolean;
};

export const Skybox: FC<SkyboxProps> = memo(
  ({
    starCount = 450,
    baseColor = getCssColorValue("scene-sky-base"),
    starColor = getCssColorValue("scene-white"),
    tintColor = getCssColorValue("scene-water-emissive"),
    introGate = false,
  }) => {
    const starGeometry = useMemo(() => {
      const positions = new Float32Array(starCount * 3);
      const sizes = new Float32Array(starCount);
      const intensities = new Float32Array(starCount);
      const phases = new Float32Array(starCount);
      const drifts = new Float32Array(starCount);

      for (let i = 0; i < starCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(Math.random() * 2 - 1);
        const radius = SKYBOX_RADIUS * 0.99;

        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = radius * Math.cos(phi);

        // Skewed small: most stars are pinpoints, a few read bright.
        sizes[i] =
          STAR_MIN_PX + Math.pow(Math.random(), 2.2) * (STAR_MAX_PX - STAR_MIN_PX);
        intensities[i] = 0.5 + Math.random() * 0.5;
        phases[i] = Math.random() * Math.PI * 2;
        drifts[i] = 0.6 + Math.random() * 0.8;
      }

      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(positions, 3)
      );
      geometry.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));
      geometry.setAttribute(
        "aIntensity",
        new Float32BufferAttribute(intensities, 1)
      );
      geometry.setAttribute("aPhase", new Float32BufferAttribute(phases, 1));
      geometry.setAttribute("aDrift", new Float32BufferAttribute(drifts, 1));

      return geometry;
    }, [starCount]);

    const skyMaterial = useMemo(() => {
      const base = new Color(baseColor);
      const tint = new Color(tintColor).lerp(
        new Color(getCssColorValue("scene-portal")),
        TINT_GREEN_FRACTION
      );

      return new ShaderMaterial({
        uniforms: {
          uOverheadColor: { value: base.clone().multiplyScalar(0.55) },
          uHorizonColor: {
            value: base.clone().multiplyScalar(2.4).lerp(tint, HORIZON_TINT_MIX),
          },
          uTintColor: { value: tint },
          // Deep-space black for the below-horizon background (see the sky
          // fragment shader): a hair of blue so it reads as space, not a hole.
          uSpaceColor: { value: new Color("#030309") },
          // The intro gate's mix: 1 = fully space black (no horizon band),
          // 0 = the normal sky. Driven in the useFrame below when `introGate`
          // is set; otherwise it stays 0 and the sky is untouched.
          uSpaceMix: { value: 0 },
        },
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        side: BackSide,
        depthWrite: false,
        depthTest: false,
      });
    }, [baseColor, tintColor]);

    const starMaterial = useMemo(
      () =>
        new ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: 1 },
            uColor: { value: new Color(starColor) },
          },
          vertexShader: STAR_VERTEX_SHADER,
          fragmentShader: STAR_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
        }),
      [starColor]
    );

    useEffect(() => {
      return () => {
        starGeometry.dispose();
        skyMaterial.dispose();
        starMaterial.dispose();
      };
    }, [starGeometry, skyMaterial, starMaterial]);

    useFrame((state, delta) => {
      // The stars hold still while the title screen is up: the planet turns
      // beneath a stationary camera and logo, so a drifting star field would
      // read as "the sky is spinning" and fight the planet's spin. The drift
      // (and the twinkle) freeze at the dismissal instant and resume once the
      // flight begins, so the sky is static during the intro and alive after.
      const introStarted = useMainMenuIntroStore.getState().introStarted;
      if (introStarted) {
        driftTimeRef.current += state.clock.elapsedTime - lastTimeRef.current;
      }
      lastTimeRef.current = state.clock.elapsedTime;
      starMaterial.uniforms["uTime"].value = driftTimeRef.current;
      starMaterial.uniforms["uPixelRatio"].value = state.gl.getPixelRatio();
      // The intro gate: the horizon band is mixed to space black while the
      // intro runs, then fades back in over `SKY_HORIZON_FADE_SECONDS` once
      // the flight lands — the same timing as the atmosphere's reveal, so the
      // two effects appear together. `introGate` is off for the game scene and
      // the editor, so their skies stay untouched.
      if (introGate) {
        const target = introFinished ? 0 : 1;
        const step = delta / SKY_HORIZON_FADE_SECONDS;
        spaceMixRef.current = Math.min(
          Math.max(spaceMixRef.current + (target > spaceMixRef.current ? step : -step), 0),
          1
        );
        skyMaterial.uniforms["uSpaceMix"].value = spaceMixRef.current;
      }
      // Keep the sky sphere outside the camera: the group's scale is written
      // directly each frame (the group is NOT frozen — its scale changes with
      // the camera's distance, so freezing it would strand the dome and the
      // stars at the base radius).
      const distance = state.camera.position.length();
      const scale = Math.max(
        SKYBOX_MIN_SCALE,
        (distance + SKYBOX_MARGIN) / SKYBOX_RADIUS
      );
      groupRef.current?.scale.setScalar(scale);
    });

    const groupRef = useRef<Group>(null);
    // The drift/twinkle clock: it advances only once the title screen is
    // dismissed (see the useFrame above), so the sky is static during the
    // intro and alive after. `lastTimeRef` tracks the previous frame's clock
    // reading so the delta is the wall-clock gap, not the accumulated time.
    const driftTimeRef = useRef(0);
    const lastTimeRef = useRef(0);
    // The intro gate's fade state: 1 while the intro is running (the band is
    // hidden), ramping to 0 once the flight lands. Mirrors the atmosphere's
    // reveal so both effects appear together.
    const spaceMixRef = useRef(introGate ? 1 : 0);
    const introFinished = useMainMenuIntroStore(introFinishedSelector);

    return (
      <group name="skybox" ref={groupRef}>
        <mesh geometry={skyGeometry} material={skyMaterial} renderOrder={-1} />
        <points
          geometry={starGeometry}
          material={starMaterial}
          renderOrder={-1}
        />
      </group>
    );
  }
);

Skybox.displayName = "Skybox";
