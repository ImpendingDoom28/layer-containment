import { useFrame } from "@react-three/fiber";
import { FC, memo, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Box3,
  BufferGeometry,
  BufferAttribute,
  DoubleSide,
  LineBasicMaterial,
  LineLoop,
  MeshBasicMaterial,
  Sphere,
  Vector3,
  type Group,
} from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { REGEN_RING_GEOMETRY } from "./primitives/UpgradeVisualGeometries";

type CorrupterAuraRingProps = {
  /** World radius of the corrupter's field (the `corrupterAura.radius`). */
  radius: number;
  /** The corrupter's body color (the ring is tinted with it). */
  color: string;
};

// The running current: the same crisp ground-ring stripe as the regen circle
// (REGEN_RING_GEOMETRY — the dimensions the user asked to reuse), scaled so
// the world radius is exactly the aura radius, with a faint counter-rotating
// stripe beneath and a bright, branching current that travels the edge
// faster than the chain tower's bolt (the "smaller and faster" version).

// The current's leg (top of the body -> a running point on the ring edge) and
// two small side branches, re-rolled every flicker tick.
const ARC_SEGMENTS = 8;
const ARC_BRANCH_SEGMENTS = 3;
const ARC_BRANCHES_PER_ARC = 2;
const ARC_TOTAL_SEGMENTS =
  ARC_SEGMENTS + ARC_BRANCHES_PER_ARC * ARC_BRANCH_SEGMENTS;
// A current that runs the ring in well under a second (faster than the chain
// bolt's sweep).
const ARC_SWEEP_SPEED = 5.2;
// Re-roll faster than the chain bolt's 24 Hz: the crackle reads as faster.
const ARC_FLICKER_HZ = 36;
// Wobble around the leg's centerline, tapering to the anchored ends.
const ARC_WOBBLE = 0.1;
const CORE_WIDTH = 0.035;
const GLOW_WIDTH = 0.09;
const CORE_OPACITY = 0.95;
const GLOW_OPACITY = 0.22;
const BASE_RING_OPACITY = 0.4;
const DISC_OPACITY = 0.08;
const BASE_ROT_SPEED = -0.4;
const BASE_RING_SEGMENTS = 96;

const createCircleGeometry = (
  radius: number,
  segments: number
): BufferGeometry => {
  const points = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    points[i * 3] = Math.cos(theta) * radius;
    points[i * 3 + 1] = 0;
    points[i * 3 + 2] = Math.sin(theta) * radius;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(points, 3));
  return geometry;
};

// A `LineSegmentsGeometry` pre-sized for the whole arc (one segment slot each
// for the main leg + the branches). `setPositions`/`setColors` wrap the passed
// arrays without copying, so the two must be distinct.
const createArcGeometry = (segments: number, radius: number): LineSegmentsGeometry => {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(new Float32Array(segments * 6));
  geometry.setColors(new Float32Array(segments * 6));
  // Finite bounds sized to the ring's edge (radius + wobble + the glow
  // half-width) instead of a sentinel: the enemy's `computeBoundingRadius`
  // (frustumCulling) unions the subtree's bounds, so a ±1e5 box would make the
  // whole enemy uncullable. The lines still keep `frustumCulled = false`
  // (three's per-object cull stays off).
  const bound =
    radius + 0.35 /* branch reach */ + ARC_WOBBLE + GLOW_WIDTH / 2 + 0.05;
  geometry.boundingSphere = new Sphere(new Vector3(), bound);
  geometry.boundingBox = new Box3(
    new Vector3(-bound, -0.1, -bound),
    new Vector3(bound, 0.4, bound)
  );
  return geometry;
};

/**
 * Writes one re-rolled arc (a wobbled leg from the body to the running ring
 * point, plus side branches) into a `LineSegmentsGeometry`'s instance buffers.
 * The leg's two ends are anchored exactly (the struck points are the arc's
 * tips); the wobble tapers to zero at both ends.
 */
const rollArc = (
  geometry: LineSegmentsGeometry,
  radius: number,
  headAngle: number,
  tailAngle: number,
  salt: number,
  time: number
): void => {
  const start = geometry.getAttribute("instanceStart") as BufferAttribute;
  const cStart = geometry.getAttribute("instanceColorStart") as BufferAttribute;
  if (!start || !cStart) return;
  const posArr = start.array as Float32Array;
  const colArr = cStart.array as Float32Array;

  const headX = Math.cos(headAngle) * radius;
  const headZ = Math.sin(headAngle) * radius;
  const tailX = Math.cos(tailAngle) * radius;
  const tailZ = Math.sin(tailAngle) * radius;

  // Seeded PRNG, re-seeded every flicker tick: stable across frames at a given
  // tick (the salt keeps the core/glow passes independent), so the current
  // crackles rather than being pure per-frame noise.
  let seed = (Math.floor(time * ARC_FLICKER_HZ) * 2654435761 + salt * 40503) >>> 0;
  if (seed === 0) seed = 0x9e3779b9;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let seg = 0;
  const write = (
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    fade: number
  ): void => {
    if (seg >= ARC_TOTAL_SEGMENTS) return;
    const o = seg * 6;
    posArr[o] = x1; posArr[o + 1] = y1; posArr[o + 2] = z1;
    posArr[o + 3] = x2; posArr[o + 4] = y2; posArr[o + 5] = z2;
    colArr[o] = fade; colArr[o + 1] = fade; colArr[o + 2] = fade;
    colArr[o + 3] = fade; colArr[o + 4] = fade; colArr[o + 5] = fade;
    seg += 1;
  };

  // The main current: a wobbled line *along the ring's edge* from the running
  // point (head) back to the trailing point (tail) — a lightning patch that
  // travels around the circumference as the sweep advances. Both ends sit on
  // the ground ring (y ≈ 0, lifted a hair to clear the disc).
  const legCount = ARC_SEGMENTS;
  const vx = new Array<number>(legCount + 1);
  const vy = new Array<number>(legCount + 1);
  const vz = new Array<number>(legCount + 1);
  for (let i = 0; i <= legCount; i += 1) {
    const t = i / legCount;
    const angle = tailAngle + (headAngle - tailAngle) * t;
    const taper = Math.sin(t * Math.PI);
    const wobble = ARC_WOBBLE * taper;
    vx[i] = Math.cos(angle) * radius + (rand() - 0.5) * 2 * wobble;
    vy[i] = 0.03 + (rand() - 0.5) * 2 * wobble * 0.35;
    vz[i] = Math.sin(angle) * radius + (rand() - 0.5) * 2 * wobble;
  }
  vx[0] = tailX; vy[0] = 0.03; vz[0] = tailZ; // anchored to the ring edge
  vx[legCount] = headX; vy[legCount] = 0.03; vz[legCount] = headZ; // anchored to the ring edge

  for (let i = 0; i < legCount; i += 1) {
    // The current brightens toward the running head (the discharge tip).
    const fade = 0.4 + 0.6 * (1 - i / legCount);
    write(vx[i], vy[i], vz[i], vx[i + 1], vy[i + 1], vz[i + 1], fade);
  }

  // Two small branches peeling off the leg's midpoints (little forks that
  // flicker, like real lightning).
  for (let b = 0; b < ARC_BRANCHES_PER_ARC; b += 1) {
    const base = 2 + Math.floor(rand() * (legCount - 3));
    let bdx = (rand() - 0.5) * 2;
    let bdy = 0.05 + (rand() - 0.5) * 0.08;
    let bdz = (rand() - 0.5) * 2;
    const bLen = Math.hypot(bdx, bdy, bdz) || 1;
    bdx /= bLen; bdy /= bLen; bdz /= bLen;
    let bx = vx[base];
    let by = vy[base];
    let bz = vz[base];
    for (let s = 0; s < ARC_BRANCH_SEGMENTS; s += 1) {
      const step = 0.05 + rand() * 0.05;
      write(bx, by, bz, bx + bdx * step, by + bdy * step, bz + bdz * step, 0.3);
      bx += bdx * step; by += bdy * step; bz += bdz * step;
    }
  }

  // Cap the draw to the slots actually written this frame.
  geometry.instanceCount = seg;
  start.needsUpdate = true;
  cStart.needsUpdate = true;
};

/**
 * The Corrupter's electromagnetic field, visualized: a faint blue ground ring
 * at the field's radius (the regen circle's geometry/dimensions, scaled to the
 * aura radius) with a bright, branching current running along its edge — the
 * chain tower's bolt, smaller and faster. Driven on the simulation clock, so it
 * freezes with the world (the frozen-clock showcase renders one static pose).
 */
export const CorrupterAuraRing: FC<CorrupterAuraRingProps> = memo(
  ({ radius, color }) => {
    const reducedMotion = useReducedMotion();
    const { getSimulationTime } = useSimulationClock();

    const baseRingRef = useRef<LineLoop>(null);
    const groupRef = useRef<Group>(null);

    const baseRingGeometry = useMemo(
      () => createCircleGeometry(radius, BASE_RING_SEGMENTS),
      [radius]
    );
    const coreGeometry = useMemo(
      () => createArcGeometry(ARC_TOTAL_SEGMENTS, radius),
      [radius]
    );
    const glowGeometry = useMemo(
      () => createArcGeometry(ARC_TOTAL_SEGMENTS, radius),
      [radius]
    );

    const baseRingMaterial = useMemo(
      () =>
        new LineBasicMaterial({
          color,
          transparent: true,
          opacity: BASE_RING_OPACITY,
          depthWrite: false,
        }),
      [color]
    );
    const discMaterial = useMemo(
      () =>
        new MeshBasicMaterial({
          color,
          transparent: true,
          opacity: DISC_OPACITY,
          side: DoubleSide,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      [color]
    );
    const coreMaterial = useMemo(
      () =>
        new LineMaterial({
          color,
          linewidth: CORE_WIDTH,
          worldUnits: true,
          transparent: true,
          opacity: CORE_OPACITY,
          vertexColors: true,
          depthWrite: false,
          toneMapped: false,
        }),
      [color]
    );
    const glowMaterial = useMemo(
      () =>
        new LineMaterial({
          color,
          linewidth: GLOW_WIDTH,
          worldUnits: true,
          transparent: true,
          opacity: GLOW_OPACITY,
          vertexColors: true,
          blending: AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      [color]
    );

    // `LineSegments2` is a three class (no R3F JSX type), so the passes are
    // constructed imperatively and mounted through `<primitive>` (the same
    // pattern the chain bolt pool uses).
    const coreLine = useMemo(
      () => {
        const line = new LineSegments2(coreGeometry, coreMaterial);
        line.frustumCulled = false;
        line.renderOrder = 5;
        return line;
      },
      [coreGeometry, coreMaterial]
    );
    const glowLine = useMemo(
      () => {
        const line = new LineSegments2(glowGeometry, glowMaterial);
        line.frustumCulled = false;
        line.renderOrder = 5;
        return line;
      },
      [glowGeometry, glowMaterial]
    );

    useEffect(() => {
      return () => {
        baseRingGeometry.dispose();
        coreGeometry.dispose();
        glowGeometry.dispose();
        baseRingMaterial.dispose();
        discMaterial.dispose();
        coreMaterial.dispose();
        glowMaterial.dispose();
      };
    }, [
      baseRingGeometry,
      coreGeometry,
      glowGeometry,
      baseRingMaterial,
      discMaterial,
      coreMaterial,
      glowMaterial,
    ]);

    useFrame((state) => {
      // The current runs on the simulation clock (freezes with the world;
      // reduced motion pins it to the still t = 0 pose).
      const time = reducedMotion
        ? 0
        : getSimulationTime(state.clock.elapsedTime);

      if (baseRingRef.current && !reducedMotion) {
        baseRingRef.current.rotation.y = time * BASE_ROT_SPEED;
      }

      // The running point sweeps the edge on the sim clock; the current trails
      // ~55 degrees behind it.
      const headAngle = time * ARC_SWEEP_SPEED;
      const tailAngle = headAngle + 0.95;

      rollArc(coreGeometry, radius, headAngle, tailAngle, 1, time);
      rollArc(glowGeometry, radius, headAngle, tailAngle, 2, time);
    });

    return (
      <group ref={groupRef}>
        {/* The faint filled stripe: the regen circle's geometry, scaled so the
            world radius is exactly the aura radius. */}
        <mesh
          position={[0, 0.02, 0]}
          scale={radius}
          geometry={REGEN_RING_GEOMETRY}
          material={discMaterial}
        />
        {/* The faint counter-rotating ground ring (the field's edge). */}
        <lineLoop
          ref={baseRingRef}
          geometry={baseRingGeometry}
          material={baseRingMaterial}
          position={[0, 0.03, 0]}
        />
        {/* The bright running current (core + additive glow passes). */}
        <primitive object={coreLine} />
        <primitive object={glowLine} />
      </group>
    );
  }
);

CorrupterAuraRing.displayName = "CorrupterAuraRing";
