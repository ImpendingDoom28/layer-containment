import { FC, memo, useMemo, useRef } from "react";

import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  Quaternion,
  type BufferAttribute,
  type Mesh,
} from "three";

import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";

const DEFAULT_POSITION: [number, number, number] = [0, 0, 0];
const TAU = Math.PI * 2;

const stripAlpha = (value: number): number => value - Math.floor(value);

// One quad per segment, sharing top corners with neighbours; the segment count
// tracks the circumference (clamped) so resolution stays constant.
const SEGMENT_ARC = 0.08;
const MIN_SEGMENTS = 128;
const MAX_SEGMENTS = 256;

const getSegmentCount = (range: number): number =>
  Math.min(
    MAX_SEGMENTS,
    Math.max(MIN_SEGMENTS, Math.round((TAU * range) / SEGMENT_ARC))
  );

// Two counter-rotating sines sharpened to crests; deterministic per range.
const WAVE_BASE = 0.12;
const WAVE_A1 = 0.45;
const WAVE_K1 = 3;
const WAVE_S1 = 1.2;
const WAVE_A2 = 0.18;
const WAVE_K2 = 7;
const WAVE_S2 = 2.1;

const swell = (x: number): number => {
  const s = 0.5 + 0.5 * Math.sin(x);
  return s * s * s; // pointy crests, soft troughs
};

const waveHeight = (
  theta: number,
  t: number,
  phase1: number,
  phase2: number
): number =>
  WAVE_BASE +
  WAVE_A1 * swell(theta * WAVE_K1 - t * WAVE_S1 + phase1) +
  WAVE_A2 * swell(theta * WAVE_K2 + t * WAVE_S2 + phase2);

type SegmentSpec = {
  thetaA: number;
  thetaB: number;
  baseAlpha: number;
};

const buildSegmentSpecs = (range: number): SegmentSpec[] => {
  const count = getSegmentCount(range);
  const delta = TAU / count;
  const rotation = range * 0.35;
  const specs: SegmentSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    specs.push({
      thetaA: rotation + i * delta,
      thetaB: rotation + (i + 1) * delta,
      // Subtle per-segment shimmer so the base band doesn't read flat.
      baseAlpha: 0.38 + 0.18 * stripAlpha(i * 0.31416 + range * 0.5719),
    });
  }
  return specs;
};

/**
 * One quad per segment on the ring line, reaching up to the swell height;
 * per-vertex colour fades to alpha 0 at the animated top.
 */
const buildRangeFadeWallGeometry = (
  range: number,
  specs: SegmentSpec[],
  phase1: number,
  phase2: number
): BufferGeometry => {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  specs.forEach((spec, i) => {
    const ca = Math.cos(spec.thetaA);
    const sa = Math.sin(spec.thetaA);
    const cb = Math.cos(spec.thetaB);
    const sb = Math.sin(spec.thetaB);
    const hA = waveHeight(spec.thetaA, 0, phase1, phase2);
    const hB = waveHeight(spec.thetaB, 0, phase1, phase2);
    // 0: base/left, 1: base/right, 2: top/right, 3: top/left.
    positions.push(
      ca * range,
      0,
      sa * range,
      cb * range,
      0,
      sb * range,
      cb * range,
      hB,
      sb * range,
      ca * range,
      hA,
      sa * range
    );
    // Solid white at the base, transparent at the top.
    colors.push(
      1,
      1,
      1,
      spec.baseAlpha,
      1,
      1,
      1,
      spec.baseAlpha,
      1,
      1,
      1,
      0,
      1,
      1,
      1,
      0
    );
    const base = i * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  // The 4-item colour attribute enables the alpha-vertex-colour shader path.
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
};

type WallEntry = {
  geometry: BufferGeometry;
  segments: SegmentSpec[];
  phase1: number;
  phase2: number;
};

// One entry per distinct range, shared by every wall of that range.
const wallCache = new Map<number, WallEntry>();

const getWallEntry = (range: number): WallEntry => {
  const key = Math.round(range * 100) / 100;
  let entry = wallCache.get(key);
  if (!entry) {
    const segments = buildSegmentSpecs(key);
    const phase1 = key * 1.7;
    const phase2 = key * 0.9317 + 2.1;
    entry = {
      segments,
      phase1,
      phase2,
      geometry: buildRangeFadeWallGeometry(key, segments, phase1, phase2),
    };
    wallCache.set(key, entry);
  }
  return entry;
};

// One shared additive material; the per-vertex alpha carries the crest fade.
let wallMaterial: MeshBasicMaterial | null = null;
const getWallMaterial = (): MeshBasicMaterial => {
  if (!wallMaterial) {
    wallMaterial = new MeshBasicMaterial({
      color: "#ffffff",
      vertexColors: true,
      transparent: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
    });
  }
  return wallMaterial;
};

// A hidden stand-in quad keeping the wall's shader program mounted all
// session, so the first selection never pays a compile stall.
let prewarmGeometry: BufferGeometry | null = null;
const getPrewarmGeometry = (): BufferGeometry => {
  if (!prewarmGeometry) {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)
    );
    geometry.setAttribute(
      "color",
      new Float32BufferAttribute(
        [1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0],
        4
      )
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    prewarmGeometry = geometry;
  }
  return prewarmGeometry;
};

/**
 * Keeps the wall's shader program compiled during loading. Mount once per scene.
 */
export const RangeFadeWallPrewarm: FC = () => {
  const geometry = useMemo(() => getPrewarmGeometry(), []);
  const material = useMemo(() => getWallMaterial(), []);
  return (
    <group visible={false}>
      <mesh geometry={geometry} material={material} raycast={() => null} />
    </group>
  );
};

RangeFadeWallPrewarm.displayName = "RangeFadeWallPrewarm";

type RangeFadeWallProps = {
  range: number;
  position?: [number, number, number];
  /** Absolute orientation (placement overlay); takes precedence over rotation. */
  quaternion?: Quaternion;
  /** Local orientation (inside an already-oriented group). */
  rotation?: [number, number, number];
};

/**
 * The animated light wall around the range ring, on the simulation clock
 * (freezes on pause). Shared by the selected tower and the placement preview.
 */
export const RangeFadeWall: FC<RangeFadeWallProps> = memo(
  ({ range, position = DEFAULT_POSITION, quaternion, rotation }) => {
    const reducedMotion = useReducedMotion();
    const { getSimulationTime } = useSimulationClock();
    const entry = useMemo(() => getWallEntry(range), [range]);
    const meshRef = useRef<Mesh>(null);

    // Mutates the shared geometry's top-vertex Y in place — no allocations.
    useFrame((state) => {
      const mesh = meshRef.current;
      if (!mesh) return;
      const positions = entry.geometry.getAttribute(
        "position"
      ) as BufferAttribute;
      const { segments, phase1, phase2 } = entry;
      const t = reducedMotion ? 0 : getSimulationTime(state.clock.elapsedTime);
      for (let i = 0; i < segments.length; i += 1) {
        positions.setY(
          i * 4 + 2,
          waveHeight(segments[i].thetaB, t, phase1, phase2)
        );
        positions.setY(
          i * 4 + 3,
          waveHeight(segments[i].thetaA, t, phase1, phase2)
        );
      }
      positions.needsUpdate = true;
    });

    return (
      <group
        position={position}
        quaternion={quaternion}
        rotation={quaternion ? undefined : rotation}
      >
        <mesh
          ref={meshRef}
          geometry={entry.geometry}
          material={getWallMaterial()}
          raycast={() => null}
        />
      </group>
    );
  }
);

RangeFadeWall.displayName = "RangeFadeWall";
