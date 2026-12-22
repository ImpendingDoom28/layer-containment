import { FC, memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  Color,
  FrontSide,
  ShaderMaterial,
  SphereGeometry,
  type Mesh,
} from "three";

import { useLevelStatics } from "../../../core/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import {
  getGroundSegments,
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../utils/planetSurfaceMapping";
import { TERRAIN_NOISE_GLSL } from "../../../utils/terrainNoise";
import {
  getVeinBursts,
  type VeinBurst,
} from "../../../utils/planetVeins";
import { freezeSubtree } from "../../../utils/freezeSubtree";
import { getCssColorValue } from "../../ui/lib/cssUtils";

// Sits a hair above the surface so pulses glow on top of the regolith instead
// of z-fighting it.
const VEIN_LIFT = 0.03;

// GLSL loop bound; unused slots are skipped in the fragment shader.
const MAX_BURSTS = 30;

// Passed as uniforms so the GLSL and the JS port (`planetVeins`) can't drift.
const CRACK_SCALE = 1.6;
const CRACK_SOFTNESS = 0.055;
const VEIN_CORE_POWER = 3.0;
const VEIN_HALO_POWER = 1.5;
const VEIN_HALO_STRENGTH = 0.25;
// One-shot pulse envelope: quick rise, then light sweeps centre→rim and
// drains centre-first. The lit window is a fixed real duration (LIT_SECONDS);
// the cycle is only spacing.
const LIT_SECONDS = 4.5;
const RISE_FRACTION = 0.1;
const SWEEP_END = 1.5 / LIT_SECONDS;
const SWEEP_BAND = 0.18;
const FADE_BAND = 0.35;

const VEIN_VERTEX_SHADER = /* glsl */ `
varying vec3 vDir;
varying vec3 vWorldPos;

void main() {
  vDir = normalize(position);
  vWorldPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VEIN_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform int uBurstCount;
uniform float uPolar[${MAX_BURSTS}];
uniform float uAzimuth[${MAX_BURSTS}];
uniform float uRadius[${MAX_BURSTS}];
uniform float uCycle[${MAX_BURSTS}];
uniform float uDuty[${MAX_BURSTS}];
uniform float uPhase[${MAX_BURSTS}];
uniform float uPlanetRadius;
uniform float uCorePower;
uniform float uHaloPower;
uniform float uHaloStrength;
uniform float uRiseEnd;
uniform float uSweepEnd;
uniform float uSweepBand;
uniform float uFadeBand;
uniform float uCrackScale;
uniform float uCrackSoftness;
uniform float uPeak;

varying vec3 vDir;
varying vec3 vWorldPos;

${TERRAIN_NOISE_GLSL}

void main() {
  vec3 dir = normalize(vDir);
  float intensity = 0.0;

  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    if (i >= uBurstCount) break;

    float sinP = sin(uPolar[i]);
    vec3 center = vec3(sinP * cos(uAzimuth[i]), cos(uPolar[i]), sinP * sin(uAzimuth[i]));
    vec3 east = vec3(-sin(uAzimuth[i]), 0.0, cos(uAzimuth[i]));
    vec3 north = cross(center, east);

    // Dot product is an angle; scaled by radius to arc length.
    float dx = dot(dir, east) * uPlanetRadius;
    float dz = dot(dir, north) * uPlanetRadius;
    float localR = length(vec2(dx, dz));
    if (localR >= uRadius[i]) continue;

    float dNorm = localR / uRadius[i];

    // Checked before the crack field so a dark burst skips the expensive
    // noise sampling — most of the sphere is dark at any moment.
    float lit = mod(uTime - uPhase[i], uCycle[i]) / (uCycle[i] * uDuty[i]);
    if (lit >= 1.0) continue;
    float ignite = lit < uRiseEnd ? smoothstep(0.0, uRiseEnd, lit) : 1.0;

    // Same world-XZ scale as the regolith shaders so the pulse lights exactly
    // the cracks the surface carved.
    float field = planetCrackField( vWorldPos.xz * uCrackScale );
    float soft = smoothstep( 0.0, uCrackSoftness, field );
    float core = pow( soft, uCorePower );
    float halo = pow( soft, uHaloPower ) * uHaloStrength;
    float network = core + halo;
    // Soft edge: fades to zero at the disc rim.
    float edge = 1.0 - smoothstep(uRadius[i] * 0.7, uRadius[i], localR);

    // Outward sweep centre→rim; front softened over uSweepBand.
    float front = (lit / uSweepEnd) * (1.0 + uSweepBand);
    float reveal = smoothstep(0.0, 1.0, clamp((front - uSweepBand - dNorm) / uSweepBand, 0.0, 1.0));

    // Radial drain: darkness travels centre→rim; front softened over
    // uFadeBand. Before the drain the whole revealed network is lit.
    float drainFront = lit <= uSweepEnd ? 0.0 : ((lit - uSweepEnd) / (1.0 - uSweepEnd)) * (1.0 + uFadeBand);
    float drain = 1.0 - smoothstep(0.0, 1.0, clamp((drainFront - dNorm) / uFadeBand, 0.0, 1.0));

    // Only the crack network lights up — no separate source glow at the centre.
    intensity += network * reveal * drain * edge * ignite;
  }

  intensity = min(intensity, 1.0);
  if (intensity <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Additive blending: color is uColor, alpha carries intensity.
  gl_FragColor = vec4(uColor, intensity * uPeak);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Write the per-load burst set into the uniform arrays.
const writeBurstUniforms = (
  material: ShaderMaterial,
  bursts: VeinBurst[]
): void => {
  const set = (name: string, values: number[]): void => {
    (material.uniforms[name].value as Float32Array).set(values);
  };
  material.uniforms["uBurstCount"].value = bursts.length;
  set("uPolar", bursts.map((b) => b.polar));
  set("uAzimuth", bursts.map((b) => b.azimuth));
  set("uRadius", bursts.map((b) => b.radius));
  set("uCycle", bursts.map((b) => b.cycle));
  set("uDuty", bursts.map((b) => b.duty));
  set("uPhase", bursts.map((b) => b.phase));
};

/**
 * Living energy veins: one-shot pulses on the planet's crack network, animated
 * on the pause-aware simulation clock and frozen under `prefers-reduced-motion`.
 * Bursts are rolled fresh per level load. Shader is compiled during the loading
 * screen by `ShaderReadyGate`.
 */
export const PlanetVeins: FC = memo(() => {
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const reducedMotion = useReducedMotion();
  const { getSimulationTime } = useSimulationClock();

  const radius = getPlanetRadius(gridSize, tileSize);

  // Same facet grid as Ground so the carrier's chords sag the same amount —
  // VEIN_LIFT holds on every facet and Ground never clips the pulses.
  const geometry = useMemo(() => {
    const segments = getGroundSegments(radius);
    return new SphereGeometry(radius + VEIN_LIFT, segments, segments);
  }, [radius]);

  // One burst set per level load.
  const bursts = useMemo(() => {
    if (gridSize <= 0) return null;
    return getVeinBursts();
  }, [gridSize, tileSize]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new Color(getCssColorValue("scene-water-emissive")) },
          uBurstCount: { value: 0 },
          uPolar: { value: new Float32Array(MAX_BURSTS) },
          uAzimuth: { value: new Float32Array(MAX_BURSTS) },
          uRadius: { value: new Float32Array(MAX_BURSTS) },
          uCycle: { value: new Float32Array(MAX_BURSTS) },
          uDuty: { value: new Float32Array(MAX_BURSTS) },
          uPhase: { value: new Float32Array(MAX_BURSTS) },
          uPlanetRadius: { value: radius },
          uCorePower: { value: VEIN_CORE_POWER },
          uHaloPower: { value: VEIN_HALO_POWER },
          uHaloStrength: { value: VEIN_HALO_STRENGTH },
          uCrackScale: { value: CRACK_SCALE },
          uCrackSoftness: { value: CRACK_SOFTNESS },
          uRiseEnd: { value: RISE_FRACTION },
          uSweepEnd: { value: SWEEP_END },
          uSweepBand: { value: SWEEP_BAND },
          uFadeBand: { value: FADE_BAND },
          uPeak: { value: 0.55 },
        },
        vertexShader: VEIN_VERTEX_SHADER,
        fragmentShader: VEIN_FRAGMENT_SHADER,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: FrontSide,
      }),
    [radius]
  );

  useLayoutEffect(() => {
    if (bursts) writeBurstUniforms(material, bursts);
  }, [bursts, material]);

  const meshRef = useRef<Mesh>(null);

  useLayoutEffect(() => {
    if (meshRef.current) freezeSubtree(meshRef.current);
  }, [geometry]);

  useFrame((state) => {
    // Reduced motion: still frame at t = 0.
    material.uniforms["uTime"].value = reducedMotion
      ? 0
      : getSimulationTime(state.clock.elapsedTime);
  });

  useLayoutEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);
  useLayoutEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  if (!bursts) return null;

  return (
    <group name="planet-veins">
      <mesh
        ref={meshRef}
        name="planet-veins-sphere"
        geometry={geometry}
        material={material}
        position={[0, getPlanetSphereMeshPositionY(radius), 0]}
        raycast={() => null}
      />
    </group>
  );
});

PlanetVeins.displayName = "PlanetVeins";
