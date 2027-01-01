import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  Vector3,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  ShaderMaterial,
  Box3,
  BufferGeometry,
  type Mesh,
  type Points,
} from "three";

import { getRegenGlowTexture } from "./primitives/glowTextures";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import { useLodMode } from "../../contexts/LodContext";
import {
  sampleEffectDetail,
  type EffectDetail,
} from "../../graphics/effectDetail";
import { useSimulationClock } from "../../contexts/SimulationClockContext";
import { REGEN_RING_GEOMETRY } from "./primitives/UpgradeVisualGeometries";
import { type UpgradePartProps, regenParticleCount } from "./upgradeLayout";

// Ring geometry is unit radius; the tier scale keeps it clear of the body.
const REGEN_RING_SCALE_BASE = 1.04;
const REGEN_RING_SCALE_STEP = 0.05;
// More glow points per tier; faster rise than before so the stream doesn't sit on the enemy.

const REGEN_POINT_SIZE = 0.22;
const REGEN_POINT_SIZE_GROWTH = 1.0;

// Same crisp basic material as the selected tower's range circle, tinted with
// the upgrade color. Cached per color; never disposed (app-lifetime, tiny).
const regenRingMaterialCache = new Map<string, MeshBasicMaterial>();
const getRegenRingMaterial = (color: string): MeshBasicMaterial => {
  const entry = regenRingMaterialCache.get(color);
  if (entry) return entry;
  const material = new MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    side: DoubleSide,
    depthWrite: false,
  });
  regenRingMaterialCache.set(color, material);
  return material;
};

// Billboarding point sprites instead of faceted spheres (the old low-poly
// SphereGeometry read as chunky dots): additively blended so overlapping
// points merge into a stream. One `Points` per enemy; point size follows
// three's size-attenuation convention so points shrink with distance.
const REGEN_POINT_VERTEX_SHADER = /* glsl */ `
  attribute float aProgress;
  uniform float uSize;
  uniform float uScale;
  uniform float uGrowth;
  varying float vProgress;
  void main() {
    vProgress = aProgress;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * (1.0 + uGrowth * aProgress) * uScale / max(-mvPosition.z, 1e-4);
    gl_Position = projectionMatrix * mvPosition;
  }
`;
const REGEN_POINT_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vProgress;
  void main() {
    // The glow texture always exists in the browser; node never compiles this shader.
    // Fade in on spawn and out on the way up so the stream reads as a plume.
    float alpha = 0.85 * sin(vProgress * 3.14159265359);
    gl_FragColor = vec4(uColor, alpha);
    gl_FragColor *= texture2D(uMap, gl_PointCoord);
  }
`;
// The viewport uniform belongs to the stream; other canvases can have different sizes.
const createRegenPointMaterial = (color: string): ShaderMaterial =>
  new ShaderMaterial({
    vertexShader: REGEN_POINT_VERTEX_SHADER,
    fragmentShader: REGEN_POINT_FRAGMENT_SHADER,
    uniforms: {
      uSize: { value: REGEN_POINT_SIZE },
      uScale: { value: 1 },
      uGrowth: { value: REGEN_POINT_SIZE_GROWTH },
      uColor: { value: new Color(color) },
      uMap: { value: getRegenGlowTexture() },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
  });
// Buffer sized for the max tier; visible count set per enemy via drawRange.
// Attributes are mutated every frame, so each enemy owns its geometry (a shared
// one would clobber the others); disposed on unmount.
const REGEN_POINT_MAX = regenParticleCount(3);
const createRegenPointGeometry = (): BufferGeometry => {
  const positions = new Float32Array(REGEN_POINT_MAX * 3);
  const progress = new Float32Array(REGEN_POINT_MAX);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aProgress", new BufferAttribute(progress, 1));
  // Static conservative bounds for the largest stream; the points are
  // `frustumCulled={false}`, so these only feed the enemy group's own
  // frustum-culling radius.
  const bounds = new Box3();
  bounds.min.set(-0.75, 0, -0.75);
  bounds.max.set(0.75, 0.85, 0.75);
  geometry.boundingBox = bounds;
  return geometry;
};

// The regen ring's animated wave: the same traveling-swelling band as the
// range wall (RangeFadeWall), built at unit radius and scaled per enemy.
const REGEN_WAVE_SEGMENTS = 96;
const REGEN_WAVE_DELTA = (Math.PI * 2) / REGEN_WAVE_SEGMENTS;
// Scaled down to a gentle crest (~a fifth of the ring radius) — proportional
// to the ring because the geometry is unit-radius and scaled per enemy.
const REGEN_WAVE_HEIGHT = 0.25;
const REGEN_WAVE_BASE = 0.12;
const REGEN_WAVE_A1 = 0.45;
const REGEN_WAVE_K1 = 3;
const REGEN_WAVE_S1 = 1.2;
const REGEN_WAVE_A2 = 0.18;
const REGEN_WAVE_K2 = 7;
const REGEN_WAVE_S2 = 2.1;

// Same formula as RangeFadeWall's waveHeight: two counter-rotating sine
// components sharpened to crest-like peaks.
const regenWaveCrest = (theta: number, t: number): number => {
  const s1 = 0.5 + 0.5 * Math.sin(theta * REGEN_WAVE_K1 - t * REGEN_WAVE_S1);
  const s2 = 0.5 + 0.5 * Math.sin(theta * REGEN_WAVE_K2 + t * REGEN_WAVE_S2);
  return (
    (REGEN_WAVE_BASE +
      REGEN_WAVE_A1 * s1 * s1 * s1 +
      REGEN_WAVE_A2 * s2 * s2 * s2) *
    REGEN_WAVE_HEIGHT
  );
};

const createRegenWaveGeometry = (): BufferGeometry => {
  const delta = (Math.PI * 2) / REGEN_WAVE_SEGMENTS;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < REGEN_WAVE_SEGMENTS; i += 1) {
    const thetaA = i * delta;
    const thetaB = (i + 1) * delta;
    const hA = regenWaveCrest(thetaA, 0);
    const hB = regenWaveCrest(thetaB, 0);
    // 0: base/left, 1: base/right, 2: top/right, 3: top/left.
    positions.push(
      Math.cos(thetaA),
      0,
      Math.sin(thetaA),
      Math.cos(thetaB),
      0,
      Math.sin(thetaB),
      Math.cos(thetaB),
      hB,
      Math.sin(thetaB),
      Math.cos(thetaA),
      hA,
      Math.sin(thetaA)
    );
    // Per-vertex alpha: solid at the ring line, fading to 0 at the crest.
    colors.push(1, 1, 1, 0.45, 1, 1, 1, 0.45, 1, 1, 1, 0, 1, 1, 1, 0);
    const base = i * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
};

// One material per color (tinted additive, vertex alpha carries the crest
// fade); never disposed (app-lifetime, tiny).
const regenWaveMaterialCache = new Map<string, MeshBasicMaterial>();
const getRegenWaveMaterial = (color: string): MeshBasicMaterial => {
  const entry = regenWaveMaterialCache.get(color);
  if (entry) return entry;
  const material = new MeshBasicMaterial({
    color,
    vertexColors: true,
    transparent: true,
    blending: AdditiveBlending,
    side: DoubleSide,
    depthWrite: false,
  });
  regenWaveMaterialCache.set(color, material);
  return material;
};

export const RegenerationEffect = ({ enemySize, layout }: UpgradePartProps) => {
  const reducedMotion = useReducedMotion();
  const { getSimulationTime } = useSimulationClock();
  const mode = useLodMode();
  const detailRef = useRef<EffectDetail | undefined>(undefined);
  const scratch = useMemo(() => new Vector3(), []);
  const startTime = useRef<number | undefined>(undefined);
  const ringRef = useRef<Mesh>(null);
  const regenWaveRef = useRef<Mesh>(null);
  const regenPointsRef = useRef<Points>(null);
  // Per-enemy buffer: positions + progress are mutated per frame.
  const regenPointGeometry = useMemo(
    () => (layout.hasRegen ? createRegenPointGeometry() : undefined),
    [layout.hasRegen]
  );
  useEffect(() => {
    return () => {
      regenPointGeometry?.dispose();
    };
  }, [regenPointGeometry]);

  // Per-enemy buffer: top vertices are mutated per frame.
  const regenWaveGeometry = useMemo(
    () => (layout.hasRegen ? createRegenWaveGeometry() : undefined),
    [layout.hasRegen]
  );
  useEffect(() => {
    return () => {
      regenWaveGeometry?.dispose();
    };
  }, [regenWaveGeometry]);

  const pointMaterial = useMemo(
    () => createRegenPointMaterial(layout.regenColor),
    [layout.regenColor]
  );
  useEffect(() => () => pointMaterial.dispose(), [pointMaterial]);

  useFrame((state) => {
    const ring = ringRef.current;
    if (!ring || !layout.hasRegen) return;
    const now = getSimulationTime(state.clock.elapsedTime);
    startTime.current ??= now;
    const time = reducedMotion ? 0 : now - startTime.current;
    const waveTime = reducedMotion ? 0 : now;
    const pulse = 1 + Math.sin(time * 2.4) * 0.04;

    const detail = sampleEffectDetail(
      mode,
      state.camera,
      ring,
      scratch,
      detailRef.current
    );
    detailRef.current = detail;

    // The same ring scale anchors the glow stream to the band.
    const ringScale =
      REGEN_RING_SCALE_BASE + (layout.regenTier - 1) * REGEN_RING_SCALE_STEP;
    ring.scale.setScalar(enemySize * ringScale * pulse);
    // The crest travels around the ring on the simulation clock.
    const wave = regenWaveRef.current;
    if (wave) wave.visible = detail === 0 && !reducedMotion;
    if (wave?.visible) {
      wave.scale.setScalar(enemySize * ringScale * pulse);
      const wavePositions = regenWaveGeometry?.getAttribute("position") as
        BufferAttribute | undefined;
      if (wavePositions) {
        for (let i = 0; i < REGEN_WAVE_SEGMENTS; i += 1) {
          wavePositions.setY(
            i * 4 + 2,
            regenWaveCrest((i + 1) * REGEN_WAVE_DELTA, waveTime)
          );
          wavePositions.setY(
            i * 4 + 3,
            regenWaveCrest(i * REGEN_WAVE_DELTA, waveTime)
          );
        }
        wavePositions.needsUpdate = true;
      }
    }
    const points = regenPointsRef.current;
    if (points) points.visible = detail !== 2 && !reducedMotion;
    if (points?.visible) {
      const { position, aProgress } = points.geometry.attributes as {
        position: BufferAttribute;
        aProgress: BufferAttribute;
      };
      const posArray = position.array as Float32Array;
      const progressArray = aProgress.array as Float32Array;
      const particleCount =
        detail === 0
          ? layout.regenParticleCount
          : Math.ceil(layout.regenParticleCount / 2);
      // Only the tier's points are drawn (buffer sized for the max tier).
      points.geometry.setDrawRange(0, particleCount);
      for (let i = 0; i < particleCount; i++) {
        const progress = (time * 0.8 + i / particleCount) % 1;
        // Each point spirals as it climbs, so the stream reads as
        // emanating from the ring.
        const angle = i * ((Math.PI * 2) / particleCount) + time * 0.25;
        const radius = enemySize * ringScale * (0.98 + progress * 0.12);
        posArray[i * 3] = Math.cos(angle) * radius;
        posArray[i * 3 + 1] = enemySize * (0.05 + progress * 1.4);
        posArray[i * 3 + 2] = Math.sin(angle) * radius;
        progressArray[i] = progress;
      }
      position.needsUpdate = true;
      aProgress.needsUpdate = true;
      // Match three's size-attenuation scale (half the viewport height).
      pointMaterial.uniforms["uScale"].value = state.size.height * 0.5;
    }
  });

  return (
    <>
      <mesh
        ref={ringRef}
        // Tiny +y keeps the flat ring just above the path surface to
        // avoid z-fighting.
        position={[0, 0.03 * enemySize, 0]}
        scale={
          enemySize *
          (REGEN_RING_SCALE_BASE +
            (layout.regenTier - 1) * REGEN_RING_SCALE_STEP)
        }
        geometry={REGEN_RING_GEOMETRY}
        material={getRegenRingMaterial(layout.regenColor)}
      />
      {/* Animated wave band standing on the ring line (the range-wall
                traveling swell); the frame loop drives the crest. */}
      <mesh
        ref={regenWaveRef}
        position={[0, 0.03 * enemySize, 0]}
        scale={
          enemySize *
          (REGEN_RING_SCALE_BASE +
            (layout.regenTier - 1) * REGEN_RING_SCALE_STEP)
        }
        geometry={regenWaveGeometry}
        material={getRegenWaveMaterial(layout.regenColor)}
      />
      {/* One `Points` object (one draw call) for the whole stream. */}
      <points
        ref={regenPointsRef}
        geometry={regenPointGeometry}
        material={pointMaterial}
        frustumCulled={false}
      />
    </>
  );
};
