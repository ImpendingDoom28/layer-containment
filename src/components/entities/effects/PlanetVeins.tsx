import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  ShaderMaterial,
  type Mesh,
} from "three";

import {
  gridSizeSelector,
  useLevelStore,
} from "../../../core/stores/useLevelStore";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { getPlanetRadius, flatFieldToSphereSurface } from "../../../utils/planetSurfaceMapping";
import { TERRAIN_NOISE_GLSL } from "../../../utils/terrainNoise";
import { getVeinBand } from "../../../utils/planetVeins";
import { freezeSubtree } from "../../../utils/freezeSubtree";
import { getCssColorValue } from "../../ui/lib/cssUtils";

// The band sits a hair above the planet surface so the veins glow on top of the
// regolith instead of z-fighting it (the ground is a faceted sphere a hair
// below the analytic surface the band is laid on).
const VEIN_LIFT = 0.03;

// Radial/angular resolution of the band. Fine enough that the veins read as
// continuous filaments from the default camera; coarse enough that the whole
// ring stays a couple of thousand triangles (one draw call).
const U_SEGMENTS = 192;
const V_SEGMENTS = 20;

// Field tuning — kept in one place; the fragment shader receives these as
// uniforms so the GLSL and the JS port (see `planetVeins`) can't drift.
const VEIN_SCALE = 0.55;
const VEIN_SHARP = 4.2;
const VEIN_POWER = 7.0;
const CLUSTER_SCALE = 0.16;
const FLOW_K = 6.0;
const FLOW_A = 2.0;
const FLOW_SPEED = 0.45;
const BASE_GLOW = 0.32;

const VEIN_VERTEX_SHADER = /* glsl */ `
varying vec2 vFlat;

void main() {
  // The band's uv holds the point's flat-field (x, z) — the shader samples the
  // vein field in flat-field space, exactly as the JS port does, while the
  // position attribute carries the sphere-mapped surface point.
  vFlat = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VEIN_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uInner;
uniform float uOuter;
uniform float uFade;
uniform float uScale;
uniform float uSharp;
uniform float uPower;
uniform float uClusterScale;
uniform float uFlowK;
uniform float uFlowA;
uniform float uFlowSpeed;
uniform float uBaseGlow;

varying vec2 vFlat;

${TERRAIN_NOISE_GLSL}

void main() {
  // Flat-field distance from the board center (the board spans
  // [-boardHalf, boardHalf], so the veins live just outside the rim and fade
  // over the halo).
  float r = length(vFlat);
  float radial =
    smoothstep(uInner, uInner + uFade, r) *
    (1.0 - smoothstep(uOuter - uFade, uOuter, r));
  if (radial <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // The vein network: the shared planet noise field, thresholded to its near-
  // zero isolines (thin filaments), modulated by a low-frequency patchiness so
  // the veins gather in organic clusters.
  float f = terrainFbm(vFlat * uScale);
  float veins = pow(clamp(1.0 - abs(f) * uSharp, 0.0, 1.0), uPower);
  float cluster = 0.5 + 0.5 * terrainFbm(vFlat * uClusterScale);
  float network = veins * cluster;
  if (network <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // The crawling light: a wave over the field, with a slow swirl around the
  // board, travelling on the simulation clock. A low base glow keeps the veins
  // from going fully dark between pulses.
  float angle = atan(vFlat.y, vFlat.x);
  float flow = 0.5 + 0.5 * sin(f * uFlowK + angle * uFlowA - uTime * uFlowSpeed);
  float intensity = network * radial * (uBaseGlow + (1.0 - uBaseGlow) * flow);

  // Additive blending multiplies the source by its alpha (SrcAlpha), so the
  // color is uColor and the alpha carries the intensity: the glow scales
  // linearly with intensity (setting the color to intensity would square it).
  gl_FragColor = vec4(uColor, intensity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Build the annulus band: an (angular x radial) grid of vertices, each mapped
// from its flat-field (x, z) onto the planet sphere (plus the lift), with the
// flat (x, z) stored in `uv` for the shader. Returns a BufferGeometry.
const buildVeinBandGeometry = (
  boardHalf: number,
  radius: number
): BufferGeometry => {
  const { inner, outer } = getVeinBand(boardHalf);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j <= V_SEGMENTS; j += 1) {
    const r = inner + ((outer - inner) * j) / V_SEGMENTS;
    for (let i = 0; i <= U_SEGMENTS; i += 1) {
      const angle = (i / U_SEGMENTS) * Math.PI * 2;
      const flatX = r * Math.cos(angle);
      const flatZ = r * Math.sin(angle);
      const { surfacePoint, normal } = flatFieldToSphereSurface(flatX, flatZ, radius);
      positions.push(
        surfacePoint.x + normal.x * VEIN_LIFT,
        surfacePoint.y + normal.y * VEIN_LIFT,
        surfacePoint.z + normal.z * VEIN_LIFT
      );
      uvs.push(flatX, flatZ);
    }
  }

  for (let j = 0; j < V_SEGMENTS; j += 1) {
    for (let i = 0; i < U_SEGMENTS; i += 1) {
      const a = j * (U_SEGMENTS + 1) + i;
      const b = a + 1;
      const c = a + (U_SEGMENTS + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
};

/**
 * The living energy veins: a faint cyan web of light crawling across the
 * exposed planet surface (the regolith ring around the board), so the area
 * behind/around the field reads as a powered, alive planet instead of empty
 * rock. Purely view-side (no simulation) — one always-mounted additive band
 * whose fragment shader draws the veins, animated on the pause-aware
 * simulation clock (it freezes with the world on pause) and frozen to a still
 * frame under `prefers-reduced-motion`. Its shader is compiled during the
 * loading screen by the `ShaderReadyGate` (the band is always in the scene
 * graph), so the first visible frame never hitches.
 */
export const PlanetVeins: FC = memo(() => {
  const gridSize = useLevelStore(gridSizeSelector);
  const tileSize = useGameStore(tileSizeSelector);
  const reducedMotion = useReducedMotion();
  const { getSimulationTime } = useSimulationClock();

  const boardHalf = (gridSize * tileSize) / 2;
  const radius = getPlanetRadius(gridSize, tileSize);
  const band = useMemo(() => getVeinBand(boardHalf), [boardHalf]);

  // Recompute only when the board/planet size changes (level load).
  const geometry = useMemo(
    () => (gridSize > 0 ? buildVeinBandGeometry(boardHalf, radius) : null),
    [boardHalf, radius, gridSize]
  );

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new Color(getCssColorValue("scene-water-emissive")) },
          uInner: { value: band.inner },
          uOuter: { value: band.outer },
          uFade: { value: band.fade },
          uScale: { value: VEIN_SCALE },
          uSharp: { value: VEIN_SHARP },
          uPower: { value: VEIN_POWER },
          uClusterScale: { value: CLUSTER_SCALE },
          uFlowK: { value: FLOW_K },
          uFlowA: { value: FLOW_A },
          uFlowSpeed: { value: FLOW_SPEED },
          uBaseGlow: { value: BASE_GLOW },
        },
        vertexShader: VEIN_VERTEX_SHADER,
        fragmentShader: VEIN_FRAGMENT_SHADER,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    [band]
  );

  const meshRef = useRef<Mesh>(null);

  useLayoutEffect(() => {
    if (meshRef.current) freezeSubtree(meshRef.current);
  }, [geometry]);

  useFrame((state) => {
    // Reduced motion: a still frame (the veins hold their t = 0 pose).
    material.uniforms["uTime"].value = reducedMotion
      ? 0
      : getSimulationTime(state.clock.elapsedTime);
  });

  // Dispose on unmount (and when the geometry is rebuilt on a level change).
  useLayoutEffect(() => {
    return () => {
      if (geometry) geometry.dispose();
    };
  }, [geometry]);
  useLayoutEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  if (!geometry) return null;

  return (
    <group name="planet-veins">
      <mesh ref={meshRef} geometry={geometry} material={material} raycast={() => null} />
    </group>
  );
});

PlanetVeins.displayName = "PlanetVeins";
