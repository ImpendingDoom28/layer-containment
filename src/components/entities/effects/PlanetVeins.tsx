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
import {
  getPlanetRadius,
  flatFieldToSphereSurface,
} from "../../../utils/planetSurfaceMapping";
import { TERRAIN_NOISE_GLSL } from "../../../utils/terrainNoise";
import {
  getVeinFade,
  getVeinFieldOffset,
} from "../../../utils/planetVeins";
import { freezeSubtree } from "../../../utils/freezeSubtree";
import { getCssColorValue } from "../../ui/lib/cssUtils";

// The veins sit a hair above the planet surface so they glow on top of the
// regolith instead of z-fighting it (the ground is a faceted sphere a hair
// below the analytic surface the veins are laid on).
const VEIN_LIFT = 0.03;

// Angular/polar resolution of the hemisphere. Fine enough that the veins read
// as continuous filaments from the default camera; coarse enough that the
// whole visible sphere stays under ~20k triangles (one draw call).
const U_SEGMENTS = 192;
const THETA_SEGMENTS = 48;

// How close to the horizon the mesh extends, in degrees from the north pole.
// Just short of 90° so the gnomonic flat radius (radius * tan(theta)) stays
// finite; the polar fade already zeroes the intensity before this edge, so
// the cut is invisible.
const THETA_MAX_DEG = 89;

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
const PEAK_INTENSITY = 0.5;
const POLAR_FADE_START = 0.1;
const POLAR_FADE_END = 0.02;

const VEIN_VERTEX_SHADER = /* glsl */ `
varying vec2 vFlat;

void main() {
  // The hemisphere's uv holds the point's flat-field (x, z) — the shader
  // samples the vein field in flat-field space, exactly as the JS port does,
  // while the position attribute carries the sphere-mapped surface point.
  vFlat = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VEIN_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform vec2 uOffset;
uniform float uInner;
uniform float uFade;
uniform float uScale;
uniform float uSharp;
uniform float uPower;
uniform float uClusterScale;
uniform float uFlowK;
uniform float uFlowA;
uniform float uFlowSpeed;
uniform float uBaseGlow;
uniform float uPeak;
uniform float uRadius;
uniform float uPolarFadeStart;
uniform float uPolarFadeEnd;

varying vec2 vFlat;

${TERRAIN_NOISE_GLSL}

void main() {
  // Flat-field distance from the board center: the board itself stays clean
  // (the rim fade), and the veins cover the rest of the visible sphere.
  float r = length(vFlat);
  float rim = smoothstep(uInner, uInner + uFade, r);
  if (rim <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // The vein network: the shared planet noise field (sampled at a random
  // per-load offset so every level gets its own web), thresholded to its
  // near-zero isolines (thin filaments), modulated by a low-frequency
  // patchiness so the veins gather in organic clusters.
  float f = terrainFbm(vFlat * uScale + uOffset);
  float veins = pow(clamp(1.0 - abs(f) * uSharp, 0.0, 1.0), uPower);
  float cluster = 0.5 + 0.5 * terrainFbm(vFlat * uClusterScale + uOffset * 0.4);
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

  // The horizon fade: the surface normal's up component is
  // radius / sqrt(r^2 + radius^2) (1 at the pole, 0 at the horizon), so the
  // veins dissolve right at the rim of the visible sphere.
  float polar = uRadius / length(vec2(r, uRadius));
  float horizon = smoothstep(uPolarFadeEnd, uPolarFadeStart, polar);

  // Additive blending multiplies the source by its alpha (SrcAlpha), so the
  // color is uColor and the alpha carries the intensity: the glow scales
  // linearly with intensity (setting the color to intensity would square it).
  // uPeak keeps the network a faint underglow, not a bright overlay.
  float intensity = uPeak * network * rim * horizon * (uBaseGlow + (1.0 - uBaseGlow) * flow);
  gl_FragColor = vec4(uColor, intensity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Build the vein hemisphere: a (polar x angular) grid of vertices, each mapped
// from its flat-field (x, z) onto the planet sphere (plus the lift), with the
// flat (x, z) stored in `uv` for the shader. The grid runs from the north pole
// (r = 0, under the board) out to THETA_MAX_DEG near the horizon. Returns a
// BufferGeometry.
const buildVeinHemisphereGeometry = (radius: number): BufferGeometry => {
  const thetaMax = (THETA_MAX_DEG / 180) * Math.PI;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j <= THETA_SEGMENTS; j += 1) {
    const theta = (j / THETA_SEGMENTS) * thetaMax;
    const flatR = radius * Math.tan(theta);
    for (let i = 0; i <= U_SEGMENTS; i += 1) {
      const phi = (i / U_SEGMENTS) * Math.PI * 2;
      const flatX = flatR * Math.cos(phi);
      const flatZ = flatR * Math.sin(phi);
      const { surfacePoint, normal } = flatFieldToSphereSurface(flatX, flatZ, radius);
      positions.push(
        surfacePoint.x + normal.x * VEIN_LIFT,
        surfacePoint.y + normal.y * VEIN_LIFT,
        surfacePoint.z + normal.z * VEIN_LIFT
      );
      uvs.push(flatX, flatZ);
    }
  }

  for (let j = 0; j < THETA_SEGMENTS; j += 1) {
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
 * exposed planet surface — the whole visible sphere around and beyond the
 * board, fading out at the horizon — so the planet reads as a powered, alive
 * body instead of empty rock. Purely view-side (no simulation) — one
 * always-mounted additive hemisphere whose fragment shader draws the veins,
 * animated on the pause-aware simulation clock (it freezes with the world on
 * pause) and frozen to a still frame under `prefers-reduced-motion`. The web
 * is sampled from a random per-load offset, so every level load gets a
 * different vein network. Its shader is compiled during the loading screen by
 * the `ShaderReadyGate` (the hemisphere is always in the scene graph), so the
 * first visible frame never hitches.
 */
export const PlanetVeins: FC = memo(() => {
  const gridSize = useLevelStore(gridSizeSelector);
  const tileSize = useGameStore(tileSizeSelector);
  const reducedMotion = useReducedMotion();
  const { getSimulationTime } = useSimulationClock();

  const boardHalf = (gridSize * tileSize) / 2;
  const radius = getPlanetRadius(gridSize, tileSize);

  // One rebuild per level load: the hemisphere geometry, the board rim fade,
  // and a fresh random offset into the vein field (a different web per level).
  const field = useMemo(() => {
    if (gridSize <= 0) return null;
    return {
      geometry: buildVeinHemisphereGeometry(radius),
      fade: getVeinFade(boardHalf),
      offset: getVeinFieldOffset(),
    };
  }, [boardHalf, radius, gridSize]);

  // One material per field rebuild (level load): it carries the field's
  // offset and the board's rim fade as uniforms.
  const material = useMemo(() => {
    if (!field) return null;
    return new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color(getCssColorValue("scene-water-emissive")) },
        uOffset: { value: [field.offset[0], field.offset[1]] },
        uInner: { value: field.fade.inner },
        uFade: { value: field.fade.fade },
        uScale: { value: VEIN_SCALE },
        uSharp: { value: VEIN_SHARP },
        uPower: { value: VEIN_POWER },
        uClusterScale: { value: CLUSTER_SCALE },
        uFlowK: { value: FLOW_K },
        uFlowA: { value: FLOW_A },
        uFlowSpeed: { value: FLOW_SPEED },
        uBaseGlow: { value: BASE_GLOW },
        uPeak: { value: PEAK_INTENSITY },
        uRadius: { value: radius },
        uPolarFadeStart: { value: POLAR_FADE_START },
        uPolarFadeEnd: { value: POLAR_FADE_END },
      },
      vertexShader: VEIN_VERTEX_SHADER,
      fragmentShader: VEIN_FRAGMENT_SHADER,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
  }, [field, radius]);

  const meshRef = useRef<Mesh>(null);

  useLayoutEffect(() => {
    if (meshRef.current && field) freezeSubtree(meshRef.current);
  }, [field]);

  useFrame((state) => {
    // Reduced motion: a still frame (the veins hold their t = 0 pose).
    if (material) {
      material.uniforms["uTime"].value = reducedMotion
        ? 0
        : getSimulationTime(state.clock.elapsedTime);
    }
  });

  // Dispose on unmount (and when the field is rebuilt on a level change).
  useLayoutEffect(() => {
    return () => {
      if (field) field.geometry.dispose();
    };
  }, [field]);
  useLayoutEffect(() => {
    return () => {
      if (material) material.dispose();
    };
  }, [material]);

  if (!field || !material) return null;

  return (
    <group name="planet-veins">
      <mesh
        ref={meshRef}
        geometry={field.geometry}
        material={material}
        raycast={() => null}
      />
    </group>
  );
});

PlanetVeins.displayName = "PlanetVeins";
