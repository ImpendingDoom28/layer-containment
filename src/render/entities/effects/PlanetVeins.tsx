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

import { useLevelStatics } from "../../../app/hooks/useLevelStatics";
import { tileSizeSelector, useGameStore } from "../../../app/stores/useGameStore";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import {
  getGroundSegments,
  getPlanetRadius,
  getPlanetSphereMeshPositionY,
} from "../../../game/level/planetSurfaceMapping";
import { CRACK_SOFTNESS, TERRAIN_NOISE_GLSL } from "../../graphics/terrainNoise";
import {
  getVeinBursts,
  type VeinBurst,
} from "../../graphics/planetVeins";
import { freezeSubtree } from "../../graphics/freezeSubtree";
import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";

// The maximum burst count (the GLSL loop bound): the random per-load count is
// clamped to this, and unused slots are skipped in the fragment shader.
const MAX_BURSTS = 30;

const VEIN_CORE_POWER = 3.0;
const VEIN_HALO_POWER = 1.5;
const VEIN_HALO_STRENGTH = 0.25;
// The one-shot pulse envelope (fractions of the lit part of a burst's cycle):
// a quick rise, then the light sweeps outward from the centre to the rim (the
// energy leaving the core), then it drains away — the darkness starts at the
// centre and travels outward to the rim, so the outermost cracks hold the
// light the longest and each flash reads as a single event losing its power
// rather than a steady glow. The lit window has a fixed real duration
// (LIT_SECONDS) on every burst — the cycle is only the spacing — so the sweep
// always takes the same ~1.5 s. The sweep front is softened over SWEEP_BAND
// disc radii, the drain front over FADE_BAND.
const LIT_SECONDS = 4.5;
const RISE_FRACTION = 0.1;
const SWEEP_END = 1.5 / LIT_SECONDS;
const SWEEP_BAND = 0.18;
const FADE_BAND = 0.35;

const VEIN_VERTEX_SHADER = /* glsl */ `
varying vec3 vDir;
varying vec3 vLocalPos;

void main() {
  // The mesh is a sphere centred on the planet, so the normalised local
  // position is the surface direction (1 at the north pole, 0 at the
  // horizon's up component).
  vDir = normalize(position);
  // The crack network is sampled in the sphere's OWN (object) space, matching
  // the ground regolith (which also samples object space), so the pulses light
  // exactly the cracks the surface carved AND the whole network turns with the
  // sphere when the main menu spins the planet. A world-space sample would pin
  // the cracks to the world and let the pulses slide across the surface as it
  // rotates.
  vLocalPos = position;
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
uniform float uCrackSoftness;
uniform float uPeak;

varying vec3 vDir;
varying vec3 vLocalPos;

${TERRAIN_NOISE_GLSL}

void main() {
  vec3 dir = normalize(vDir);
  float envelope = 0.0;
  // Derivatives must run before the non-uniform burst branches.
  float footprint = terrainFootprint( vLocalPos.xz );

  // Each burst: a one-shot pulse on its own per-load cycle — the planet's
  // crack network (the same recessed cuts the regolith shaders carve) lit as a
  // wave of light sweeps outward from the centre to the rim, then it drains
  // away from the centre outward (the centre goes dark first, the rim last).
  // The light appears only on and around the cracks (no separate glow at a
  // centre point).
  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    if (i >= uBurstCount) break;

    float sinP = sin(uPolar[i]);
    vec3 center = vec3(sinP * cos(uAzimuth[i]), cos(uPolar[i]), sinP * sin(uAzimuth[i]));
    vec3 east = vec3(-sin(uAzimuth[i]), 0.0, cos(uAzimuth[i]));
    vec3 north = cross(center, east);

    // Local tangent-plane coordinates of the fragment around the burst
    // centre, in flat units: the dot product is an angle in radians, so it is
    // scaled by the planet radius to arc length (the burst radius is a flat
    // distance on the surface).
    float dx = dot(dir, east) * uPlanetRadius;
    float dz = dot(dir, north) * uPlanetRadius;
    float localR = length(vec2(dx, dz));
    if (localR >= uRadius[i]) continue;

    float dNorm = localR / uRadius[i];

    // The one-shot envelope (ignition): zero most of the cycle, a quick rise to
    // full brightness that holds for the rest of the lit window — the fade-out
    // is not a uniform brightness envelope but the radial drain below, so the
    // fractions are of the lit window. This is checked before the crack field
    // below so a fragment of a dark burst skips the (per-pixel expensive) noise
    // sampling entirely — most of the sphere is dark at any moment.
    float lit = mod(uTime - uPhase[i], uCycle[i]) / (uCycle[i] * uDuty[i]);
    if (lit >= 1.0) continue;
    float ignite = lit < uRiseEnd ? smoothstep(0.0, uRiseEnd, lit) : 1.0;

    // Soft edge: the shape fades to zero at the disc rim (no hard circle).
    float edge = 1.0 - smoothstep(uRadius[i] * 0.7, uRadius[i], localR);

    // The outward sweep: the wave of light travels from the centre to the rim
    // (in disc radii) over the sweep part of the lit window (up to uSweepEnd)
    // — the energy leaving the core. The front is softened over uSweepBand so
    // it reads as a travelling glow, not a hard ring.
    float front = (lit / uSweepEnd) * (1.0 + uSweepBand);
    float reveal = smoothstep(0.0, 1.0, clamp((front - uSweepBand - dNorm) / uSweepBand, 0.0, 1.0));

    // The radial drain: once the sweep has reached the rim, the darkness starts
    // at the centre and travels outward to the rim, so a point keeps its light
    // until the front reaches it — the centre goes dark first, the edges last,
    // and the whole disc is dark exactly at the lit window's end. The front is
    // softened over uFadeBand so it reads as a travelling darkness, not a hard
    // ring. Before the drain (drainFront 0) nothing has drained, so the whole
    // revealed network is lit.
    float drainFront = lit <= uSweepEnd ? 0.0 : ((lit - uSweepEnd) / (1.0 - uSweepEnd)) * (1.0 + uFadeBand);
    float drain = 1.0 - smoothstep(0.0, 1.0, clamp((drainFront - dNorm) / uFadeBand, 0.0, 1.0));

    envelope += reveal * drain * edge * ignite;
  }

  if (envelope <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Overlapping bursts illuminate the same cracks. Sample once, after
  // combining their envelopes, and skip the field on unlit fragments.
  float soft = planetCrackField( vLocalPos.xz, footprint, uCrackSoftness );
  float core = pow( soft, uCorePower );
  float halo = pow( soft, uHaloPower ) * uHaloStrength;
  float intensity = min( ( core + halo ) * envelope, 1.0 );

  // Additive blending multiplies the source by its alpha (SrcAlpha), so the
  // color is uColor and the alpha carries the intensity. uPeak keeps the
  // pulses a faint underglow, not a bright overlay.
  gl_FragColor = vec4(uColor, intensity * uPeak);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Write the per-load burst set into the material's uniform arrays (the unused
// slots past uBurstCount are skipped by the fragment shader).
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
 * The living energy veins: sparse, one-shot vein pulses at randomised
 * positions on the visible planet surface — each the short vein network lit as
 * a wave of light sweeps outward from the centre to the rim, then the light
 * drains away from the centre outward (the centre goes dark first, the rim
 * last), all on its own cycle, so the planet reads as living without a
 * continuous web. The light appears only on and around the cracks (no
 * separate glow at a centre point). Purely view-side (no simulation) — one
 * always-mounted additive sphere (the underside is back-face culled) whose
 * fragment shader draws the pulses, animated on the pause-aware simulation
 * clock (it freezes with the world on pause) and frozen to a still frame
 * under `prefers-reduced-motion`. The bursts (positions, sizes, timings) are
 * rolled fresh on every level load. Its shader is compiled during the loading
 * screen by the `ShaderReadyGate` (the sphere is always in the scene graph),
 * so the first visible frame never hitches.
 */
export const PlanetVeins: FC = memo(() => {
  const { gridSize } = useLevelStatics();
  const tileSize = useGameStore(tileSizeSelector);
  const reducedMotion = useReducedMotion();
  const { getSimulationTime } = useSimulationClock();

  const radius = getPlanetRadius(gridSize, tileSize);

  // Match Ground vertex for vertex. A lifted shell shifts thin cracks at
  // grazing angles, so bias only depth, leaving the sample position intact.
  const geometry = useMemo(() => {
    const segments = getGroundSegments(radius);
    return new SphereGeometry(radius, segments, segments);
  }, [radius]);

  // One burst set per level load (the gridSize/tileSize change when the level
  // loads): randomised positions, sizes, and one-shot timings.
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
        polygonOffset: true,
        polygonOffsetUnits: -2,
        side: FrontSide,
      }),
    [radius]
  );

  // Push the per-load bursts into the uniforms.
  useLayoutEffect(() => {
    if (bursts) writeBurstUniforms(material, bursts);
  }, [bursts, material]);

  const meshRef = useRef<Mesh>(null);

  useLayoutEffect(() => {
    if (meshRef.current) freezeSubtree(meshRef.current);
  }, [geometry]);

  useFrame((state) => {
    // Reduced motion: a still frame (the pulses hold their t = 0 pose — a
    // frozen, static pattern of faint veins).
    material.uniforms["uTime"].value = reducedMotion
      ? 0
      : getSimulationTime(state.clock.elapsedTime);
  });

  // Dispose on unmount (and when the geometry is rebuilt on a size change).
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
