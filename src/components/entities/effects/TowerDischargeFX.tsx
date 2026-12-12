import { useFrame } from "@react-three/fiber";
import { FC, memo, useEffect, useMemo } from "react";
import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  DoubleSide,
  MeshBasicMaterial,
  RingGeometry,
  Sphere,
  Vector3,
} from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";

type TowerDischargeFXProps = {
  /** The tower's base radius (the discharge arcs sprout from its circumference). */
  baseRadius: number;
  /** The tower's height (the arcs sprout from roughly its mid-body). */
  height: number;
};

// A disabled tower (inside a corrupter's field) discharges: short blue
// lightning arcs jump from around its body down to the ground, crackling and
// re-jumping on the simulation clock. Three arcs around the base keep the
// "electric field around the tower" read without a light per tower.

const ARC_COUNT = 3;
const ARC_SEGMENTS = 6;
// A seeded re-roll every flicker tick (crackle, not per-frame noise).
const ARC_FLICKER_HZ = 24;
// Wobble around each arc's centerline, tapering to the anchored ends.
const ARC_WOBBLE = 0.09;
const CORE_WIDTH = 0.03;
const GLOW_WIDTH = 0.08;
const CORE_OPACITY = 0.9;
const GLOW_OPACITY = 0.2;
// The discharge color (a bright, bluish white for the "electric" read).
const DISCHARGE_COLOR = "#7cc0ff";
// A faint blue glow disc at the base so the field reads from a distance.
const GLOW_DISC_OPACITY = 0.1;
const GLOW_DISC_RADIUS_FACTOR = 1.15;

const createArcGeometry = (
  segments: number,
  baseRadius: number,
  height: number
): LineSegmentsGeometry => {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(new Float32Array(segments * 6));
  geometry.setColors(new Float32Array(segments * 6));
  // Finite bounds sized to the arc extent (strike radius + wobble + the glow
  // half-width) instead of a sentinel: the arcs are small and the group's
  // `computeBoundingRadius` (frustumCulling) unions the subtree's bounds, so a
  // ±1e5 box would make the whole tower uncullable. The lines still keep
  // `frustumCulled = false` (three's per-object cull stays off).
  const bound =
    baseRadius * GLOW_DISC_RADIUS_FACTOR + ARC_WOBBLE + GLOW_WIDTH / 2 + 0.05;
  geometry.boundingSphere = new Sphere(new Vector3(0, height / 2, 0), bound);
  geometry.boundingBox = new Box3(
    new Vector3(-bound, -0.1, -bound),
    new Vector3(bound, height + 0.1, bound)
  );
  return geometry;
};

// One jagged arc from `start` down to `end` (both in local tower space),
// wobbled by `salt`-seeded jitter. Writes into the geometry's instance buffers.
const rollArc = (
  geometry: LineSegmentsGeometry,
  startX: number, startY: number, startZ: number,
  endX: number, endY: number, endZ: number,
  salt: number,
  time: number
): void => {
  const start = geometry.getAttribute("instanceStart") as BufferAttribute;
  const cStart = geometry.getAttribute("instanceColorStart") as BufferAttribute;
  if (!start || !cStart) return;
  const posArr = start.array as Float32Array;
  const colArr = cStart.array as Float32Array;

  let seed = (Math.floor(time * ARC_FLICKER_HZ) * 2654435761 + salt * 40503) >>> 0;
  if (seed === 0) seed = 0x9e3779b9;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const legCount = ARC_SEGMENTS;
  const vx = new Array<number>(legCount + 1);
  const vy = new Array<number>(legCount + 1);
  const vz = new Array<number>(legCount + 1);
  for (let i = 0; i <= legCount; i += 1) {
    const t = i / legCount;
    const taper = Math.sin(t * Math.PI);
    const wobble = ARC_WOBBLE * taper;
    vx[i] = startX + (endX - startX) * t + (rand() - 0.5) * 2 * wobble;
    vy[i] = startY + (endY - startY) * t + (rand() - 0.5) * 2 * wobble * 0.5;
    vz[i] = startZ + (endZ - startZ) * t + (rand() - 0.5) * 2 * wobble;
  }
  vx[0] = startX; vy[0] = startY; vz[0] = startZ; // anchored at the body
  vx[legCount] = endX; vy[legCount] = endY; vz[legCount] = endZ; // anchored at the ground

  for (let i = 0; i < legCount; i += 1) {
    // The arc brightens toward the ground strike (the discharge tip).
    const fade = 0.4 + 0.6 * (i / legCount);
    const o = i * 6;
    posArr[o] = vx[i]; posArr[o + 1] = vy[i]; posArr[o + 2] = vz[i];
    posArr[o + 3] = vx[i + 1]; posArr[o + 4] = vy[i + 1]; posArr[o + 5] = vz[i + 1];
    colArr[o] = fade; colArr[o + 1] = fade; colArr[o + 2] = fade;
    colArr[o + 3] = fade; colArr[o + 4] = fade; colArr[o + 5] = fade;
  }

  geometry.instanceCount = legCount;
  start.needsUpdate = true;
  cStart.needsUpdate = true;
};

/**
 * Blue lightning arcing around a disabled tower (inside a corrupter's field):
 * three short jagged arcs jump from around the body down to the ground,
 * re-rolled on the simulation clock. Driven on the sim clock so it freezes with
 * the world (the frozen-clock showcase renders one static pose).
 */
export const TowerDischargeFX: FC<TowerDischargeFXProps> = memo(
  ({ baseRadius, height }) => {
    const reducedMotion = useReducedMotion();
    const { getSimulationTime } = useSimulationClock();

    // Each arc owns a core + glow geometry (a pair of small instanced buffers)
    // and they cannot be shared: `LineSegments2` draws every instance of a
    // geometry, so a shared one would render all arcs identically.
    const coreGeoms = useMemo(
      () =>
        Array.from(
          { length: ARC_COUNT },
          () => createArcGeometry(ARC_SEGMENTS, baseRadius, height)
        ),
      [baseRadius, height]
    );
    const glowGeoms = useMemo(
      () =>
        Array.from(
          { length: ARC_COUNT },
          () => createArcGeometry(ARC_SEGMENTS, baseRadius, height)
        ),
      [baseRadius, height]
    );
    const coreMaterial = useMemo(
      () =>
        new LineMaterial({
          color: DISCHARGE_COLOR,
          linewidth: CORE_WIDTH,
          worldUnits: true,
          transparent: true,
          opacity: CORE_OPACITY,
          vertexColors: true,
          depthWrite: false,
          toneMapped: false,
        }),
      []
    );
    const glowMaterial = useMemo(
      () =>
        new LineMaterial({
          color: DISCHARGE_COLOR,
          linewidth: GLOW_WIDTH,
          worldUnits: true,
          transparent: true,
          opacity: GLOW_OPACITY,
          vertexColors: true,
          blending: AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      []
    );
    const discMaterial = useMemo(
      () =>
        new MeshBasicMaterial({
          color: DISCHARGE_COLOR,
          transparent: true,
          opacity: GLOW_DISC_OPACITY,
          side: DoubleSide,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      []
    );
    const discGeometry = useMemo(() => {
      const geometry = new RingGeometry(
        baseRadius * 0.85,
        baseRadius * GLOW_DISC_RADIUS_FACTOR,
        32
      );
      geometry.rotateX(-Math.PI / 2);
      return geometry;
    }, [baseRadius]);

    // `LineSegments2` is a three class (no R3F JSX type), so each arc's core
    // and glow passes are constructed imperatively and mounted through
    // `<primitive>` (the same pattern the chain bolt pool uses).
    const coreLines = useMemo(
      () =>
        coreGeoms.map((geom) => {
          const line = new LineSegments2(geom, coreMaterial);
          line.frustumCulled = false;
          line.renderOrder = 5;
          return line;
        }),
      [coreGeoms, coreMaterial]
    );
    const glowLines = useMemo(
      () =>
        glowGeoms.map((geom) => {
          const line = new LineSegments2(geom, glowMaterial);
          line.frustumCulled = false;
          line.renderOrder = 5;
          return line;
        }),
      [glowGeoms, glowMaterial]
    );

    useEffect(() => {
      return () => {
        coreGeoms.forEach((g) => g.dispose());
        glowGeoms.forEach((g) => g.dispose());
        coreMaterial.dispose();
        glowMaterial.dispose();
        discMaterial.dispose();
        discGeometry.dispose();
      };
    }, [
      coreGeoms,
      glowGeoms,
      coreMaterial,
      glowMaterial,
      discMaterial,
      discGeometry,
    ]);

    useFrame((state) => {
      const time = reducedMotion
        ? 0
        : getSimulationTime(state.clock.elapsedTime);

      const topY = height * 0.55; // sprout from roughly the mid-body
      const groundY = 0.03;
      const outR = baseRadius * 1.15; // the strike lands just outside the base

      for (let i = 0; i < ARC_COUNT; i += 1) {
        const angle = (i / ARC_COUNT) * Math.PI * 2 + 0.6;
        const startX = Math.cos(angle) * baseRadius;
        const startZ = Math.sin(angle) * baseRadius;
        const endAngle = angle + 0.5;
        const endX = Math.cos(endAngle) * outR;
        const endZ = Math.sin(endAngle) * outR;

        // The glow re-rolls with the core's exact salt, so it wobbles the
        // core's centerline (a halo), not a parallel line beside it.
        const salt = i * 2 + 1;
        rollArc(
          coreGeoms[i],
          startX, topY, startZ,
          endX, groundY, endZ,
          salt,
          time
        );
        rollArc(
          glowGeoms[i],
          startX, topY, startZ,
          endX, groundY, endZ,
          salt,
          time
        );
      }
    });

    return (
      <group>
        {/* The faint blue glow disc at the base. */}
        <mesh
          position={[0, 0.02, 0]}
          geometry={discGeometry}
          material={discMaterial}
        />
        {coreLines.map((line, i) => (
          <group key={i}>
            <primitive object={line} />
            <primitive object={glowLines[i]} />
          </group>
        ))}
      </group>
    );
  }
);

TowerDischargeFX.displayName = "TowerDischargeFX";
