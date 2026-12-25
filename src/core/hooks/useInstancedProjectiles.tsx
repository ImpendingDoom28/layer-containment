/** Renderer-only view: reads projectile entity state each frame and drives the instanced pools + arc/light pools. */

import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ReactElement } from "react";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useWorld } from "koota/react";
import { type Entity } from "koota";

import {
  InstancedPoolStats,
  type InstancedPoolRef,
} from "../../utils/InstancedPool";
import { patchEmissiveByInstanceColor } from "../../utils/instancedEmissivePatch";
import { patchInstancedTrailFade } from "../../utils/instancedTrailFadePatch";
import { getCssColorValue } from "../../components/ui/lib/cssUtils";
import { projectileQuery } from "../ecs/systems/projectileSystem";
import { markDynamic } from "../../utils/freezeSubtree";
import { type ProjectileStateData } from "../ecs/traits/projectile";
import { useInstancedEntity } from "./useInstancedEntity";
import { useReducedMotion } from "./useReducedMotion";

// Arc lightning: a chain of legs (tower → e1, e1 → e2, …), each a jagged fat
// line with per-frame jitter; the pool's per-arc buffers are sized for the
// worst case (tower + every hop).
const ARC_LEG_SEGMENTS = 8;
const ARC_MAX_LEGS = 4; // tower → primary + up to 3 hops
const ARC_BRANCH_SEGMENTS = 3;
const ARC_BRANCHES_PER_LEG = 1;
const ARC_MAIN_SEGMENTS = ARC_LEG_SEGMENTS * ARC_MAX_LEGS;
const ARC_BRANCH_COUNT = ARC_BRANCHES_PER_LEG * ARC_MAX_LEGS; // 1 fork per leg
const ARC_BRANCH_SEGMENT_TOTAL = ARC_BRANCH_COUNT * ARC_BRANCH_SEGMENTS;
const ARC_TOTAL_SEGMENTS = ARC_MAIN_SEGMENTS + ARC_BRANCH_SEGMENT_TOTAL;
// Sized for a heavy chain volley; 2s fire rate keeps concurrent count well under.
const CHAIN_ARC_POOL_SIZE = 8;
// End flash: bright flash when the head reaches the last enemy.
const ARC_FINAL_FLASH_FRAMES = 8;
const CHAIN_LIGHT_HEAD_LEAD = 0.25;
// The carried PointLight projects the tower color onto nearby enemies; the
// falloff is tuned to reach roughly 1.5 world units from the bolt.
const CHAIN_LIGHT_INTENSITY = 1.6;
const CHAIN_LIGHT_DISTANCE = 3.2;
const CHAIN_LIGHT_DECAY = 2;
const CHAIN_LIGHT_Y_OFFSET = 0.08;
// Constant-size pool: the scene's light count (and compiled shader programs)
// never change as bolts fire/land. Deliberately small — every mounted
// PointLight adds per-fragment light cost, and a larger pool slows
// SwiftShader-rendered CI e2e. A full pool degrades to an unlit bolt.
const CHAIN_LIGHT_POOL_SIZE = 2;

/**
 * BRL rocket built once from primitives along local +Y (base at origin), so
 * pointing +Y at the velocity orients the nose along the flight path; every
 * rocket shares this one geometry.
 */
const ROCKET_BODY_RADIUS = 0.05;
const ROCKET_BODY_LENGTH = 0.18;
const ROCKET_NOSE_LENGTH = 0.12;
const ROCKET_FIN_LENGTH = 0.1;
const ROCKET_FIN_THICKNESS = 0.012;
const ROCKET_EMISSIVE_INTENSITY = 2;

const buildRocketGeometry = (): THREE.BufferGeometry => {
  const body = new THREE.CylinderGeometry(
    ROCKET_BODY_RADIUS,
    ROCKET_BODY_RADIUS,
    ROCKET_BODY_LENGTH,
    8
  );
  body.translate(0, ROCKET_BODY_LENGTH * 0.5, 0);
  const nose = new THREE.ConeGeometry(
    ROCKET_BODY_RADIUS,
    ROCKET_NOSE_LENGTH,
    8
  );
  nose.translate(0, ROCKET_BODY_LENGTH + ROCKET_NOSE_LENGTH * 0.5, 0);
  const finLeft = new THREE.BoxGeometry(
    ROCKET_FIN_THICKNESS,
    ROCKET_FIN_LENGTH,
    ROCKET_BODY_RADIUS * 1.4
  );
  finLeft.translate(
    -ROCKET_BODY_RADIUS - ROCKET_FIN_THICKNESS * 0.5,
    ROCKET_BODY_LENGTH * 0.5,
    0
  );
  const finRight = finLeft
    .clone()
    .translate(ROCKET_BODY_RADIUS + ROCKET_FIN_THICKNESS, 0, 0);
  const merged = mergeGeometries([body, nose, finLeft, finRight], false);
  if (!merged) throw new Error("Failed to merge rocket geometry");
  return merged;
};

/**
 * Trail streaks: one pooled slot per projectile (stretched, motion-oriented
 * sphere); per-instance color tints it with the tower color and
 * `patchInstancedTrailFade` fades head → transparent tail.
 */
const TRAIL_LENGTH_FACTOR = 0.22;
const TRAIL_MAX_LENGTH = 0.8;
const TRAIL_MIN_LENGTH = 0.08;
const TRAIL_WIDTH_FACTOR = 0.4;
const TRAIL_MIN_WIDTH = 0.05;
const TRAIL_EMISSIVE_INTENSITY = 1.4;

const tempDirection = new THREE.Vector3();
const tempQuaternion = new THREE.Quaternion();
const tempUpVector = new THREE.Vector3(0, 1, 0);
const tempPosition = new THREE.Vector3();
const tempScale = new THREE.Vector3();
const trailScratchPosition = new THREE.Vector3();

type VisualPoolKind = "sphere" | "beam" | "bolt" | "rocket";

const resolveVisualPool = (
  projectileType: ProjectileStateData["projectileType"]
): VisualPoolKind => {
  if (projectileType === "beam") return "beam";
  if (projectileType === "chain") return "bolt";
  if (projectileType === "rocket") return "rocket";
  return "sphere";
};

/** Fixed pool of real `THREE.PointLight`s (drei can't instance lights). Constant size keeps the shader-program count stable. */
export type ChainLightPool = {
  /** Light objects (rendered by the hook). */
  lights: THREE.PointLight[];
  /** Grab a free light; returns -1 when full (bolt flies unlit). */
  acquire: (color: string) => number;
  release: (index: number) => void;
  /** Park every in-use light and return them to the pool. */
  releaseAll: () => void;
  setLightPose: (
    index: number,
    x: number,
    y: number,
    z: number,
    direction: THREE.Vector3
  ) => void;
};

const createChainLightPool = (size: number): ChainLightPool => {
  const lights: THREE.PointLight[] = [];
  const free: number[] = [];
  const used = new Set<number>();

  for (let i = 0; i < size; i++) {
    const light = new THREE.PointLight(
      new THREE.Color("#ffffff"),
      CHAIN_LIGHT_INTENSITY,
      CHAIN_LIGHT_DISTANCE,
      CHAIN_LIGHT_DECAY
    );
    light.intensity = 0;
    light.position.set(0, -10000, 0);
    // The carried light is driven every frame (its position follows the bolt):
    // mark it dynamic so `freezeSubtree` skips it (the arc root above has the
    // same problem — see `freezeSubtree`).
    markDynamic(light);
    lights.push(light);
    free.push(i);
  }

  const park = (index: number): void => {
    const light = lights[index];
    light.intensity = 0;
    light.position.set(0, -10000, 0);
  };

  return {
    lights,
    acquire: (color) => {
      const index = free.pop();
      if (index === undefined) return -1;
      used.add(index);
      lights[index].color.set(color);
      lights[index].intensity = CHAIN_LIGHT_INTENSITY;
      return index;
    },
    release: (index) => {
      if (!used.has(index)) return;
      used.delete(index);
      park(index);
      free.push(index);
    },
    releaseAll: () => {
      for (const index of used) {
        used.delete(index);
        park(index);
        free.push(index);
      }
    },
    setLightPose: (index, x, y, z, direction) => {
      const light = lights[index];
      if (!light || !used.has(index)) return;
      const lead = CHAIN_LIGHT_HEAD_LEAD;
      light.position.set(
        x + direction.x * lead,
        y + direction.y * lead + CHAIN_LIGHT_Y_OFFSET,
        z + direction.z * lead
      );
    },
  };
};

type ChainArcSegment = {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
};

type ChainArcLeg = {
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  /** True once the leg's head has reached its end. */
  completed: boolean;
};

type ChainArcPoolItem = {
  root: THREE.Object3D;
  core: ChainArcSegment[];
  glow: ChainArcSegment[];
  color: THREE.Color;
  /** The chain's legs; each starts where the previous one ended. */
  legs: ChainArcLeg[];
  /** Number of legs written so far (grows per hop). */
  legCount: number;
  /** Index of the leg the bolt's head is propagating along. */
  legIndex: number;
  /** Frames remaining of the end flash; 0 while propagating. */
  finalFlash: number;
};

/** Fixed pool of lightning arcs (core + glow) with per-frame jitter; constant size keeps shader-program count stable. */
type ChainArcPool = {
  items: ChainArcPoolItem[];
  coreGeometries: LineSegmentsGeometry[];
  glowGeometries: LineSegmentsGeometry[];
  free: number[];
  used: Set<number>;
  acquire: (color: string) => number;
  release: (index: number) => void;
  releaseAll: () => void;
};

const ARC_CORE_WIDTH = 0.045;
const ARC_GLOW_WIDTH = 0.11;
const ARC_CORE_OPACITY = 0.95;
const ARC_GLOW_OPACITY = 0.2;
// Jitter re-roll rate: crackle but not pure noise at 60 fps.
const ARC_FLICKER_HZ = 24;
// Per-leg wobble amplitude (world units), tapered toward the leg's ends.
const ARC_WOBBLE = 0.07;
const ARC_TAIL_LIFT = 0.04;
const ARC_BRANCH_STEP_MIN = 0.06;
const ARC_BRANCH_STEP_MAX = 0.13;
const ARC_BRANCH_UPLIFT = 0.14;

const createChainArcPool = (
  size: number,
  defaultColor: string
): ChainArcPool => {
  const emptyGeometry = (segments: number): LineSegmentsGeometry => {
    // `setPositions`/`setColors` wrap the array without copying, so the two
    // must be distinct arrays — shared memory would make color writes clobber
    // the endpoints (the arc collapses to a point near the origin).
    const positions = new Float32Array(segments * 6);
    const colors = new Float32Array(segments * 6);
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(positions);
    geometry.setColors(colors);
    // Arcs wander everywhere; keep them out of frustum culling.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    geometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(-1e5, -1e5, -1e5),
      new THREE.Vector3(1e5, 1e5, 1e5)
    );
    return geometry;
  };

  const coreMaterial = new LineMaterial({
    color: defaultColor,
    linewidth: ARC_CORE_WIDTH,
    worldUnits: true,
    transparent: true,
    opacity: ARC_CORE_OPACITY,
    vertexColors: true,
    depthWrite: false,
    toneMapped: false,
  });
  const glowMaterial = new LineMaterial({
    color: defaultColor,
    linewidth: ARC_GLOW_WIDTH,
    worldUnits: true,
    transparent: true,
    opacity: ARC_GLOW_OPACITY,
    vertexColors: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  // Each arc owns its geometry (cannot be shared: `LineSegments2` draws every
  // instance of a geometry, so a shared geometry renders all arcs identically
  // and a zero-length arc collapses the whole line).
  const coreGeometries: LineSegmentsGeometry[] = [];
  const glowGeometries: LineSegmentsGeometry[] = [];

  const items: ChainArcPoolItem[] = [];
  for (let i = 0; i < size; i += 1) {
    const coreGeometry = emptyGeometry(ARC_TOTAL_SEGMENTS);
    const glowGeometry = emptyGeometry(ARC_TOTAL_SEGMENTS);
    coreGeometries.push(coreGeometry);
    glowGeometries.push(glowGeometry);
    const root = new THREE.Object3D();
    root.position.set(0, -10000, 0);
    root.scale.set(0, 0, 0);
    // The arc root is driven every frame (its position/scale change on
    // acquire/release): mark it dynamic so `freezeSubtree` (the menu's
    // `PlanetSpin` re-bakes the whole spin group every frame) skips it and its
    // children — a frozen root would strand its world matrix at the parked
    // pose and the arc would render off-board.
    markDynamic(root);
    const core = new LineSegments2(coreGeometry, coreMaterial);
    core.frustumCulled = false;
    core.renderOrder = 5;
    const glow = new LineSegments2(glowGeometry, glowMaterial);
    glow.frustumCulled = false;
    glow.renderOrder = 5;
    root.add(core, glow);
    items.push({
      root,
      core: Array.from({ length: ARC_TOTAL_SEGMENTS }, () => ({
        x1: 0,
        y1: 0,
        z1: 0,
        x2: 0,
        y2: 0,
        z2: 0,
      })),
      glow: Array.from({ length: ARC_TOTAL_SEGMENTS }, () => ({
        x1: 0,
        y1: 0,
        z1: 0,
        x2: 0,
        y2: 0,
        z2: 0,
      })),
      color: new THREE.Color(defaultColor),
      legs: Array.from({ length: ARC_MAX_LEGS }, () => ({
        startX: 0,
        startY: 0,
        startZ: 0,
        endX: 0,
        endY: 0,
        endZ: 0,
        completed: false,
      })),
      legCount: 0,
      legIndex: 0,
      finalFlash: 0,
    });
  }

  const free: number[] = items.map((_, index) => index);
  const used = new Set<number>();

  // `visible = false` skips the draw call entirely (scale-0 alone would not);
  // idle arcs cost nothing even though the pool is always mounted.
  const hideItem = (index: number): void => {
    const item = items[index];
    item.root.visible = false;
    item.root.position.set(0, -10000, 0);
    item.root.scale.set(0, 0, 0);
  };

  return {
    items,
    coreGeometries,
    glowGeometries,
    free,
    used,
    acquire: (color) => {
      const index = free.pop();
      if (index === undefined) return -1;
      used.add(index);
      const item = items[index];
      item.color.set(color);
      item.legCount = 0;
      item.legIndex = 0;
      item.finalFlash = 0;
      item.root.visible = true;
      item.root.position.set(0, 0, 0);
      item.root.scale.set(1, 1, 1);
      return index;
    },
    release: (index) => {
      if (!used.has(index)) return;
      used.delete(index);
      free.push(index);
      hideItem(index);
    },
    releaseAll: () => {
      for (const index of Array.from(used)) {
        used.delete(index);
        free.push(index);
        hideItem(index);
      }
    },
  };
};

/** Re-roll arc endpoints; per-leg jitter (seeded by leg index) plus one side branch per leg. */
const writeArcSegments = (
  item: ChainArcPoolItem,
  headX: number,
  headY: number,
  headZ: number,
  time: number
): number => {
  let mainSegOffset = 0;
  let branchSlot = 0;

  const writeLeg = (
    leg: ChainArcLeg,
    endX: number,
    endY: number,
    endZ: number,
    seedSalt: number
  ): void => {
    const dx = endX - leg.startX;
    const dy = endY - leg.startY;
    const dz = endZ - leg.startZ;
    const length = Math.hypot(dx, dy, dz) || 1;
    const dirX = dx / length;
    const dirY = dy / length;
    const dirZ = dz / length;

    // Two perpendicular vectors for the wobble; falls back to a fixed axis
    // when the leg runs vertically.
    let px = -dirZ;
    let py = 0;
    let pz = dirX;
    const pLen = Math.hypot(px, py, pz);
    if (pLen > 1e-6) {
      px /= pLen;
      py /= pLen;
      pz /= pLen;
    } else {
      px = 1;
      py = 0;
      pz = 0;
    }
    const qx = dirY * pz - dirZ * py;
    const qy = dirZ * px - dirX * pz;
    const qz = dirX * py - dirY * px;

    // Per-leg jitter: base seed keeps crackle stable per flicker tick; the
    // salt keeps each leg's wobble independent.
    let seed =
      (Math.floor(time * ARC_FLICKER_HZ) * 2654435761 + seedSalt * 40503) >>> 0;
    if (seed === 0) seed = 0x9e3779b9;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const vertexCount = ARC_LEG_SEGMENTS + 1;
    const vx = new Array<number>(vertexCount);
    const vy = new Array<number>(vertexCount);
    const vz = new Array<number>(vertexCount);
    for (let i = 0; i < vertexCount; i += 1) {
      const t = i / ARC_LEG_SEGMENTS;
      // Wobble tapers to zero at both ends so the leg stays anchored.
      const taper = Math.sin(t * Math.PI);
      const wobble = ARC_WOBBLE * taper;
      const ox = (rand() - 0.5) * 2 * wobble;
      const oy = (rand() - 0.5) * 2 * wobble * 0.45;
      const oz = (rand() - 0.5) * 2 * wobble;
      vx[i] = leg.startX + dx * t + px * ox + qx * oz;
      vy[i] =
        leg.startY + dy * t + py * oy + qy * oz + (i === 0 ? ARC_TAIL_LIFT : 0);
      vz[i] = leg.startZ + dz * t + pz * ox + qz * oz;
    }
    // Snap the leg's end exactly so the strike point is always the tip.
    vx[vertexCount - 1] = endX;
    vy[vertexCount - 1] = endY;
    vz[vertexCount - 1] = endZ;

    for (let i = 0; i < ARC_LEG_SEGMENTS; i += 1) {
      const seg = item.core[mainSegOffset + i];
      seg.x1 = vx[i];
      seg.y1 = vy[i];
      seg.z1 = vz[i];
      seg.x2 = vx[i + 1];
      seg.y2 = vy[i + 1];
      seg.z2 = vz[i + 1];
      const g = item.glow[mainSegOffset + i];
      g.x1 = seg.x1;
      g.y1 = seg.y1;
      g.z1 = seg.z1;
      g.x2 = seg.x2;
      g.y2 = seg.y2;
      g.z2 = seg.z2;
    }
    mainSegOffset += ARC_LEG_SEGMENTS;

    // One side branch: peel off a mid-leg vertex and step outward,
    // re-jittering per frame.
    if (branchSlot < ARC_BRANCH_COUNT) {
      const base = 2 + Math.floor(rand() * (ARC_LEG_SEGMENTS - 3));
      let bdx = px * (rand() - 0.5) * 2 + qx * (rand() - 0.5) * 2 + dirX * 0.1;
      let bdy =
        py * (rand() - 0.5) * 2 + qy * (rand() - 0.5) * 2 + ARC_BRANCH_UPLIFT;
      let bdz = pz * (rand() - 0.5) * 2 + qz * (rand() - 0.5) * 2 + dirZ * 0.1;
      const bLen = Math.hypot(bdx, bdy, bdz) || 1;
      bdx /= bLen;
      bdy /= bLen;
      bdz /= bLen;
      const stepLen =
        ARC_BRANCH_STEP_MIN +
        rand() * (ARC_BRANCH_STEP_MAX - ARC_BRANCH_STEP_MIN);
      let bx = vx[base];
      let by = vy[base];
      let bz = vz[base];
      // Branch slots sit right after this leg's main slots (contiguous
      // block per leg: 8 main + 3 branch).
      const branchBase = mainSegOffset;
      for (let s = 0; s < ARC_BRANCH_SEGMENTS; s += 1) {
        const nx = bx + bdx * stepLen * (1 - s * 0.15);
        const ny = by + bdy * stepLen * (1 - s * 0.15);
        const nz = bz + bdz * stepLen * (1 - s * 0.15);
        const seg = item.core[branchBase + s];
        seg.x1 = bx;
        seg.y1 = by;
        seg.z1 = bz;
        seg.x2 = nx;
        seg.y2 = ny;
        seg.z2 = nz;
        const g = item.glow[branchBase + s];
        g.x1 = seg.x1;
        g.y1 = seg.y1;
        g.z1 = seg.z1;
        g.x2 = seg.x2;
        g.y2 = seg.y2;
        g.z2 = seg.z2;
        bx = nx;
        by = ny;
        bz = nz;
      }
      branchSlot += 1;
      mainSegOffset += ARC_BRANCH_SEGMENTS;
    }
  };

  for (let i = 0; i < item.legCount; i += 1) {
    const leg = item.legs[i];
    if (i < item.legIndex) {
      writeLeg(leg, leg.endX, leg.endY, leg.endZ, i * 131 + 7);
    } else {
      writeLeg(leg, headX, headY, headZ, i * 131 + 7);
    }
  }

  // Zero the unused tail so no slot leaks the previous occupant's geometry
  // (ghost legs); return the extent for instanceCount.
  const written = mainSegOffset;
  for (let i = written; i < ARC_TOTAL_SEGMENTS; i += 1) {
    const c = item.core[i];
    c.x1 = 0;
    c.y1 = 0;
    c.z1 = 0;
    c.x2 = 0;
    c.y2 = 0;
    c.z2 = 0;
    const g = item.glow[i];
    g.x1 = 0;
    g.y1 = 0;
    g.z1 = 0;
    g.x2 = 0;
    g.y2 = 0;
    g.z2 = 0;
  }
  return written;
};

/** Push arc segments into the geometry instance buffers; each leg fades dim root → full color at the end. */
const syncArcBuffers = (
  item: ChainArcPoolItem,
  coreGeometry: THREE.InstancedBufferGeometry | null,
  glowGeometry: THREE.InstancedBufferGeometry | null,
  writtenSegments: number,
  brightness = 1
): void => {
  // LineSegments2 draws every instance of its geometry — cap the instance
  // count to the slots actually written this frame (the current chain of
  // legs), so the rest of the buffer (zeroed by the writer) is never drawn.
  if (coreGeometry) coreGeometry.instanceCount = writtenSegments;
  if (glowGeometry) glowGeometry.instanceCount = writtenSegments;
  const write = (
    geometry: THREE.InstancedBufferGeometry | null,
    segments: ChainArcSegment[]
  ): void => {
    if (!geometry) return;
    const start = geometry.getAttribute("instanceStart") as
      THREE.InterleavedBufferAttribute | undefined;
    const end = geometry.getAttribute("instanceEnd") as
      THREE.InterleavedBufferAttribute | undefined;
    const cStart = geometry.getAttribute("instanceColorStart") as
      THREE.InterleavedBufferAttribute | undefined;
    const cEnd = geometry.getAttribute("instanceColorEnd") as
      THREE.InterleavedBufferAttribute | undefined;
    if (!start || !end || !cStart || !cEnd) return;
    // instanceStart (offset 0) and instanceEnd (offset 3) share one
    // stride-6 interleaved buffer, so the per-segment layout is
    // [startX, startY, startZ, endX, endY, endZ] in a single array. Write each
    // half to its own 3 slots (the shared buffer, not two separate arrays).
    const posArr = start.array as Float32Array;
    const colArr = cStart.array as Float32Array;
    const legRootDim = 0.45;
    const branchDim = 0.3;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      // Per-leg slot block: 8 main segments (a brightening gradient toward
      // the leg's end) then 3 branch segments (the dimmest).
      const inLeg = i % (ARC_LEG_SEGMENTS + ARC_BRANCH_SEGMENTS);
      const isBranch = inLeg >= ARC_LEG_SEGMENTS;
      const mix = isBranch
        ? branchDim
        : legRootDim + ((1 - legRootDim) * (inLeg + 1)) / ARC_LEG_SEGMENTS;
      const r = item.color.r * mix * brightness;
      const g = item.color.g * mix * brightness;
      const b = item.color.b * mix * brightness;
      const bo = 6 * i;
      posArr[bo] = seg.x1;
      posArr[bo + 1] = seg.y1;
      posArr[bo + 2] = seg.z1;
      posArr[bo + 3] = seg.x2;
      posArr[bo + 4] = seg.y2;
      posArr[bo + 5] = seg.z2;
      colArr[bo] = r;
      colArr[bo + 1] = g;
      colArr[bo + 2] = b;
      colArr[bo + 3] = r;
      colArr[bo + 4] = g;
      colArr[bo + 5] = b;
    }
    start.needsUpdate = true;
    end.needsUpdate = true;
    cStart.needsUpdate = true;
    cEnd.needsUpdate = true;
  };
  write(coreGeometry, item.core);
  write(glowGeometry, item.glow);
};

/** Per-frame arc update: re-roll jittered endpoints and upload them. */
const updateChainArc = (
  pool: ChainArcPool | null,
  index: number,
  headX: number,
  headY: number,
  headZ: number,
  time: number,
  reducedMotion: boolean
): void => {
  if (!pool || index < 0 || !pool.used.has(index)) return;
  const item = pool.items[index];
  // Reduced motion: the channel still tracks the head, but jitter is held to
  // a fixed per-arc seed (still line, no crackle).
  const jitterTime = reducedMotion ? index * 7.13 + 1.7 : time;
  const written = writeArcSegments(item, headX, headY, headZ, jitterTime);
  syncArcBuffers(
    item,
    pool.coreGeometries[index],
    pool.glowGeometries[index],
    written
  );
};

/** Extend the chain by one leg; capped at ARC_MAX_LEGS. */
const advanceChainArcLeg = (
  pool: ChainArcPool | null,
  index: number,
  x: number,
  y: number,
  z: number
): void => {
  if (!pool || index < 0 || !pool.used.has(index)) return;
  const item = pool.items[index];
  if (item.legCount >= ARC_MAX_LEGS) return;
  // Finalize the current leg at full length (a zero-end completed leg would
  // vanish).
  const current = item.legs[item.legIndex];
  current.endX = x;
  current.endY = y;
  current.endZ = z;
  current.completed = true;
  const leg = item.legs[item.legCount];
  leg.startX = x;
  leg.startY = y;
  leg.startZ = z;
  leg.endX = x;
  leg.endY = y;
  leg.endZ = z;
  leg.completed = false;
  item.legCount += 1;
  item.legIndex = item.legCount - 1;
};

/** Arm the end flash: the whole channel brightens. */
const beginArcFinalFlash = (pool: ChainArcPool | null, index: number): void => {
  if (!pool || index < 0 || !pool.used.has(index)) return;
  const item = pool.items[index];
  item.finalFlash = ARC_FINAL_FLASH_FRAMES;
};

/** End-flash update: decaying brightness boost. Head passed explicitly (the leg's stored `end` still points at its start). */
const updateChainArcFinalFlash = (
  pool: ChainArcPool | null,
  index: number,
  headX: number,
  headY: number,
  headZ: number,
  time: number,
  reducedMotion: boolean
): void => {
  if (!pool || index < 0 || !pool.used.has(index)) return;
  const item = pool.items[index];
  const flash = 1 + 1.2 * (item.finalFlash / ARC_FINAL_FLASH_FRAMES);
  if (item.finalFlash > 0) item.finalFlash -= 1;
  const jitterTime = reducedMotion ? index * 7.13 + 1.7 : time;
  const written = writeArcSegments(item, headX, headY, headZ, jitterTime);
  // Flash boosts brightness without increasing wobble, so it stays visible
  // under reduced motion.
  syncArcBuffers(
    item,
    pool.coreGeometries[index],
    pool.glowGeometries[index],
    written,
    flash
  );
};

/** View-side slot binding: the pool slots this projectile's visual occupies. */
type PooledProjectile = {
  entity: Entity;
  id: number;
  instanceIndex: number;
  /** Trail pool slot; -1 when none (beams, reduced motion). */
  trailInstanceIndex: number;
  /** Carried light slot; -1 for non-bolts. */
  lightIndex: number;
  /** Arc slot; -1 for non-bolts. */
  arcIndex: number;
  visualPool: VisualPoolKind;
  /**
   * Chain bolts only: the bolt's `start` as the sim last saw it. A changed
   * `start` means a hop (the sim re-anchors it to the struck enemy), so the
   * arc must extend a new leg. The head's own jump is not a reliable hop
   * signal (a hop can move the head backwards).
   */
  lastStartX?: number;
  lastStartY?: number;
  lastStartZ?: number;
  /** Chain bolts only: the end flash has been armed (decay runs from there). */
  flashStarted?: boolean;
};

type DrivePoseContext = {
  chainArcPool: ChainArcPool | null;
  chainLightPool: ChainLightPool | null;
  spherePool: InstancedPoolRef | null;
  rocketPool: InstancedPoolRef | null;
  trailPool: InstancedPoolRef | null;
  projectileSize: number;
  /** R3F clock elapsed time: the arc's jitter clock. */
  time: number;
  /** Reduced motion: the arc's flicker freezes to a still line. */
  reducedMotion: boolean;
};

const setBoltDirection = (
  velocityX: number,
  velocityY: number,
  velocityZ: number
): THREE.Vector3 => {
  const speed = Math.hypot(velocityX, velocityY, velocityZ);
  if (speed > 1e-6) {
    tempDirection.set(velocityX / speed, velocityY / speed, velocityZ / speed);
  } else {
    tempDirection.set(0, 1, 0);
  }
  return tempDirection;
};

export type TrailPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  length: number;
  width: number;
};

/** Trail streak pose: +Y head at the projectile, -Y tail behind. Returns null when stationary. Reuses scratch vectors — consume before the next call. */
export const computeTrailPose = (
  x: number,
  y: number,
  z: number,
  velocityX: number,
  velocityY: number,
  velocityZ: number,
  projectileSize: number
): TrailPose | null => {
  const speed = Math.hypot(velocityX, velocityY, velocityZ);
  if (speed < 1e-6) return null;

  const length = Math.min(
    TRAIL_MAX_LENGTH,
    Math.max(TRAIL_MIN_LENGTH, speed * TRAIL_LENGTH_FACTOR)
  );
  const width = Math.max(TRAIL_MIN_WIDTH, projectileSize * TRAIL_WIDTH_FACTOR);

  tempDirection.set(velocityX / speed, velocityY / speed, velocityZ / speed);
  tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
  trailScratchPosition.set(
    x - tempDirection.x * (length * 0.5),
    y - tempDirection.y * (length * 0.5),
    z - tempDirection.z * (length * 0.5)
  );
  tempScale.set(width, length, width);

  return {
    position: trailScratchPosition,
    quaternion: tempQuaternion,
    scale: tempScale,
    length,
    width,
  };
};

/** Drive one projectile's visual from its simulation state. */
const driveProjectilePose = (
  state: ProjectileStateData,
  pooled: PooledProjectile,
  ctx: DrivePoseContext
): void => {
  const {
    chainArcPool,
    chainLightPool,
    spherePool,
    rocketPool,
    trailPool,
    projectileSize,
    reducedMotion,
  } = ctx;

  if (state.projectileType === "beam") {
    // The beam's line is static (its damage is settled the frame it is
    // fired); nothing to drive beyond its initial pose.
    return;
  }

  if (state.projectileType === "chain") {
    const jitterTime = reducedMotion ? pooled.id * 7.13 + 1.7 : ctx.time;

    if (state.finalFlash) {
      // The head reached the last enemy in the chain: the whole channel
      // brightens (a decaying flash), the carried light parks on the final
      // enemy, and the channel vanishes when the sim removes the bolt.
      if (!pooled.flashStarted) {
        beginArcFinalFlash(chainArcPool, pooled.arcIndex);
        pooled.flashStarted = true;
      }
      chainLightPool?.setLightPose(
        pooled.lightIndex,
        state.currentX,
        state.currentY,
        state.currentZ,
        tempDirection.set(0, 0, 0)
      );
      updateChainArcFinalFlash(
        chainArcPool,
        pooled.arcIndex,
        state.currentX,
        state.currentY,
        state.currentZ,
        jitterTime,
        reducedMotion
      );
      return;
    }

    const headX = state.currentX;
    const headY = state.currentY;
    const headZ = state.currentZ;
    if (
      pooled.lastStartX !== undefined &&
      (state.startX !== pooled.lastStartX ||
        state.startY !== pooled.lastStartY ||
        state.startZ !== pooled.lastStartZ)
    ) {
      advanceChainArcLeg(chainArcPool, pooled.arcIndex, headX, headY, headZ);
    }
    pooled.lastStartX = state.startX;
    pooled.lastStartY = state.startY;
    pooled.lastStartZ = state.startZ;

    updateChainArc(
      chainArcPool,
      pooled.arcIndex,
      headX,
      headY,
      headZ,
      jitterTime,
      reducedMotion
    );
    chainLightPool?.setLightPose(
      pooled.lightIndex,
      headX,
      headY,
      headZ,
      setBoltDirection(state.velocityX, state.velocityY, state.velocityZ)
    );
    return;
  }

  if (state.projectileType === "rocket") {
    // The nose points along the travel direction (the finite-difference
    // velocity the sim stores), so the rocket tilts over its apex and
    // nose-dives into the impact.
    const speed = Math.hypot(state.velocityX, state.velocityY, state.velocityZ);
    if (speed > 1e-6) {
      tempDirection.set(
        state.velocityX / speed,
        state.velocityY / speed,
        state.velocityZ / speed
      );
      tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
      tempPosition.set(state.currentX, state.currentY, state.currentZ);
      rocketPool?.setTransform(
        pooled.instanceIndex,
        tempPosition,
        tempQuaternion,
        tempScale.set(1, 1, 1)
      );
    }
  } else {
    spherePool?.setPosition(
      pooled.instanceIndex,
      state.currentX,
      state.currentY,
      state.currentZ
    );
  }

  if (pooled.trailInstanceIndex >= 0 && trailPool) {
    const pose = computeTrailPose(
      state.currentX,
      state.currentY,
      state.currentZ,
      state.velocityX,
      state.velocityY,
      state.velocityZ,
      projectileSize
    );
    if (pose) {
      trailPool.setTransform(
        pooled.trailInstanceIndex,
        pose.position,
        pose.quaternion,
        pose.scale
      );
    }
  }
};

type InstancedProjectilesConfig = {
  maxProjectiles?: number;
  maxBeams?: number;
  projectileSize?: number;
  defaultColor?: string;
  emissiveIntensity?: number;
  beamEmissiveIntensity?: number;
};

type InstancedProjectilesReturn = {
  InstancedProjectiles: ReactElement;
  getActiveProjectiles: () => ProjectileStateData[];
  /** Pool stats of the trail streaks, or null when trails are disabled. */
  getTrailPoolStats: () => InstancedPoolStats | null;
  /** The chain-arc pool's per-slot core + glow geometries (test support). */
  getArcGeometries: () => Array<{
    core: LineSegmentsGeometry;
    glow: LineSegmentsGeometry;
  }>;
};

export const useInstancedProjectiles = (
  config: InstancedProjectilesConfig
): InstancedProjectilesReturn => {
  const {
    maxProjectiles = 500,
    maxBeams = 50,
    projectileSize = 0.1,
    defaultColor = getCssColorValue("scene-white"),
    emissiveIntensity = 0.8,
    beamEmissiveIntensity = 1.5,
  } = config;

  // Reduced motion: skip the decorative trail entirely.
  const reducedMotion = useReducedMotion();

  const sphereInstancesContent = useMemo(
    () => (
      <>
        <sphereGeometry args={[projectileSize, 8, 8]} />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={emissiveIntensity}
          toneMapped={false}
          onBeforeCompile={patchEmissiveByInstanceColor}
        />
      </>
    ),
    [defaultColor, emissiveIntensity, projectileSize]
  );

  const beamInstancesContent = useMemo(
    () => (
      <>
        <cylinderGeometry args={[0.05, 0.05, 1, 8]} />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={beamEmissiveIntensity}
          transparent
          opacity={0.9}
          toneMapped={false}
          onBeforeCompile={patchEmissiveByInstanceColor}
        />
      </>
    ),
    [beamEmissiveIntensity, defaultColor]
  );

  // Solid projectiles cast shadows; beams (instant light) and trails
  // (additive glow) do not.
  const { pool: spherePool, InstancedEntity: InstancedSphereInstances } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor,
      frustumCulled: false,
      castShadow: true,
      instancesContent: sphereInstancesContent,
    });

  const { pool: beamPool, InstancedEntity: InstancedBeamInstances } =
    useInstancedEntity({
      limit: maxBeams,
      defaultColor,
      frustumCulled: false,
      instancesContent: beamInstancesContent,
    });

  // Arc pool: per-arc geometries (not shared), shared materials; idle arcs
  // hidden so the pool's shader-program count stays constant.
  const chainArcPool = useMemo(
    () => createChainArcPool(CHAIN_ARC_POOL_SIZE, defaultColor),
    [defaultColor]
  );
  useEffect(
    () => () => {
      chainArcPool.coreGeometries.forEach((g) => g?.dispose());
      chainArcPool.glowGeometries.forEach((g) => g?.dispose());
      chainArcPool.items.forEach((item) => {
        item.root.removeFromParent();
      });
      const first = chainArcPool.items[0];
      if (first) {
        const core = first.root.children[0] as THREE.Object3D | undefined;
        const glow = first.root.children[1] as THREE.Object3D | undefined;
        (
          core as { material?: THREE.Material } | undefined
        )?.material?.dispose();
        (
          glow as { material?: THREE.Material } | undefined
        )?.material?.dispose();
      }
    },
    [chainArcPool]
  );

  const rocketGeometry = useMemo(() => buildRocketGeometry(), []);
  useEffect(() => () => rocketGeometry.dispose(), [rocketGeometry]);

  const rocketInstancesContent = useMemo(
    () => (
      <>
        <primitive object={rocketGeometry} attach="geometry" />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={ROCKET_EMISSIVE_INTENSITY}
          toneMapped={false}
          onBeforeCompile={patchEmissiveByInstanceColor}
        />
      </>
    ),
    [defaultColor, rocketGeometry]
  );

  const { pool: rocketPool, InstancedEntity: InstancedRocketInstances } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor,
      frustumCulled: false,
      castShadow: true,
      instancesContent: rocketInstancesContent,
    });

  const trailInstancesContent = useMemo(
    () => (
      <>
        <sphereGeometry args={[0.5, 8, 8]} />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={TRAIL_EMISSIVE_INTENSITY}
          transparent
          opacity={1}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          onBeforeCompile={(shader) => {
            patchEmissiveByInstanceColor(shader);
            patchInstancedTrailFade(shader);
          }}
        />
      </>
    ),
    [defaultColor]
  );

  // The pool is always full capacity; the `wantTrail` guard keeps slots
  // unacquired under reduced motion — no remount needed when toggled.
  const { pool: trailPool, InstancedEntity: InstancedTrailInstances } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor,
      frustumCulled: false,
      instancesContent: trailInstancesContent,
    });

  // Fixed-size light pool: the scene's light count stays constant, so no
  // shader program is recompiled as bolts come and go.
  const chainLightPool = useMemo(
    () => createChainLightPool(CHAIN_LIGHT_POOL_SIZE),
    []
  );

  // Keyed by entity handle (not projectile id): a run restart re-uses ids,
  // and an id-reusing replacement must release the predecessor's visual.
  const projectilesRef = useRef<Map<Entity, PooledProjectile>>(new Map());

  const world = useWorld();

  useEffect(() => {
    const projectilesRefCurrent = projectilesRef.current;

    return () => {
      projectilesRefCurrent.clear();
    };
  }, []);

  const pools = useMemo(
    () => ({
      beam: beamPool,
      sphere: spherePool,
      rocket: rocketPool,
      trail: trailPool,
    }),
    [beamPool, spherePool, rocketPool, trailPool]
  );

  const releaseSlots = useCallback(
    (projectile: PooledProjectile): void => {
      // Chain bolts have no mesh slot; only other pool kinds release here.
      if (projectile.visualPool !== "bolt") {
        pools[projectile.visualPool]?.release(projectile.instanceIndex);
      }

      if (projectile.trailInstanceIndex >= 0) {
        pools.trail?.release(projectile.trailInstanceIndex);
      }

      if (projectile.lightIndex >= 0) {
        chainLightPool.release(projectile.lightIndex);
      }

      if (projectile.arcIndex >= 0) {
        chainArcPool.release(projectile.arcIndex);
      }
    },
    [chainArcPool, chainLightPool, pools]
  );

  // Bind a new projectile to its visual slots; a full pool degrades
  // gracefully. The initial pose is set here so the first frame shows the
  // projectile at its launch point.
  const bindProjectile = useCallback(
    (entity: Entity, state: ProjectileStateData): void => {
      const visualPool = resolveVisualPool(state.projectileType);
      const color = state.color || defaultColor;
      const dx = state.targetX - state.startX;
      const dy = state.targetY - state.startY;
      const dz = state.targetZ - state.startZ;
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);

      // Chain bolts skip the mesh pool (their body is the arc + light).
      const pool = visualPool === "bolt" ? null : pools[visualPool];
      const index = pool ? pool.acquire() : -1;

      // Spheres and rockets get a trail slot; bolts get none (the arc is the
      // motion).
      const wantTrail =
        (visualPool === "sphere" || visualPool === "rocket") && !reducedMotion;
      const trailPool = wantTrail ? pools.trail : null;
      const trailIndex = trailPool ? trailPool.acquire() : -1;

      // A full light pool degrades to an unlit bolt.
      const lightIndex =
        visualPool === "bolt" ? chainLightPool.acquire(color) : -1;

      // A full arc pool degrades to a headless bolt (still flies and hits).
      const arcIndex = visualPool === "bolt" ? chainArcPool.acquire(color) : -1;

      const pooledProjectile: PooledProjectile = {
        entity,
        id: state.id,
        instanceIndex: index,
        trailInstanceIndex: wantTrail && trailIndex !== -1 ? trailIndex : -1,
        lightIndex,
        arcIndex,
        visualPool,
      };

      projectilesRef.current.set(entity, pooledProjectile);

      if (visualPool === "beam") {
        const midX = (state.startX + state.targetX) / 2;
        const midY = (state.startY + state.targetY) / 2;
        const midZ = (state.startZ + state.targetZ) / 2;

        tempDirection.set(dx, dy, dz);
        if (length > 1e-6) tempDirection.multiplyScalar(1 / length);
        else tempDirection.set(0, 1, 0);
        tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
        tempPosition.set(midX, midY, midZ);
        tempScale.set(1, length, 1);

        pool?.setTransform(index, tempPosition, tempQuaternion, tempScale);
      } else if (visualPool === "bolt") {
        // The arc starts as a single leg from the muzzle.
        if (arcIndex >= 0) {
          const item = chainArcPool.items[arcIndex];
          const leg = item.legs[0];
          leg.startX = state.startX;
          leg.startY = state.startY;
          leg.startZ = state.startZ;
          leg.endX = state.startX;
          leg.endY = state.startY;
          leg.endZ = state.startZ;
          item.legCount = 1;
          item.legIndex = 0;
          // Write the pose in the bind frame: a reused slot would otherwise
          // draw the previous bolt's legs (ghost legs).
          const written = writeArcSegments(
            item,
            state.startX,
            state.startY,
            state.startZ,
            0
          );
          syncArcBuffers(
            item,
            chainArcPool.coreGeometries[arcIndex],
            chainArcPool.glowGeometries[arcIndex],
            written
          );
        }
        const speed0 = Math.hypot(
          state.velocityX,
          state.velocityY,
          state.velocityZ
        );
        if (speed0 > 1e-6) {
          tempDirection.set(
            state.velocityX / speed0,
            state.velocityY / speed0,
            state.velocityZ / speed0
          );
        } else {
          tempDirection.set(0, 1, 0);
        }
        chainLightPool.setLightPose(
          lightIndex,
          state.startX,
          state.startY,
          state.startZ,
          tempDirection
        );
      } else if (visualPool === "rocket") {
        // Point the nose at the launch velocity.
        const speed0 = Math.hypot(
          state.velocityX,
          state.velocityY,
          state.velocityZ
        );
        if (speed0 > 1e-6) {
          tempDirection.set(
            state.velocityX / speed0,
            state.velocityY / speed0,
            state.velocityZ / speed0
          );
        } else {
          tempDirection.set(0, 1, 0);
        }
        tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
        tempPosition.set(state.startX, state.startY, state.startZ);
        tempScale.set(1, 1, 1);
        pool?.setTransform(index, tempPosition, tempQuaternion, tempScale);
      } else {
        pool?.setPosition(index, state.startX, state.startY, state.startZ);
        pool?.setScale(index, 1, 1, 1);
      }

      pool?.setColor(index, color);

      if (pooledProjectile.trailInstanceIndex >= 0 && trailPool) {
        const pose = computeTrailPose(
          state.startX,
          state.startY,
          state.startZ,
          state.velocityX,
          state.velocityY,
          state.velocityZ,
          projectileSize
        );
        if (pose) {
          trailPool.setTransform(
            pooledProjectile.trailInstanceIndex,
            pose.position,
            pose.quaternion,
            pose.scale
          );
        }
        trailPool.setColor(pooledProjectile.trailInstanceIndex, color);
      }
    },
    [
      chainArcPool,
      chainLightPool,
      defaultColor,
      pools,
      projectileSize,
      reducedMotion,
    ]
  );

  // Sync: release removed entities' slots, bind new ones, drive poses.
  const syncProjectiles = useCallback(
    (time: number): void => {
      const projectiles = projectilesRef.current;

      // Sweep expired bindings before binding new ones so a freed slot can
      // be acquired in this same sync.
      const liveEntities = new Set<Entity>();
      world.query(projectileQuery).readEach((_, entity) => {
        liveEntities.add(entity);
      });
      for (const [entity, pooled] of projectiles) {
        if (liveEntities.has(entity)) continue;
        releaseSlots(pooled);
        projectiles.delete(entity);
      }

      world.query(projectileQuery).readEach(([state], entity) => {
        const pooled = projectiles.get(entity);
        if (pooled) {
          driveProjectilePose(state, pooled, {
            chainArcPool,
            chainLightPool,
            spherePool,
            rocketPool,
            trailPool,
            projectileSize,
            time,
            reducedMotion,
          });
        } else {
          bindProjectile(entity, state);
        }
      });
    },
    [
      bindProjectile,
      chainArcPool,
      chainLightPool,
      releaseSlots,
      rocketPool,
      spherePool,
      trailPool,
      world,
    ]
  );

  useFrame((state) => {
    syncProjectiles(state.clock.elapsedTime);
  });

  const getActiveProjectiles = useCallback((): ProjectileStateData[] => {
    const states: ProjectileStateData[] = [];
    world.query(projectileQuery).readEach(([state]) => {
      states.push(state);
    });
    return states;
  }, [world]);

  const getTrailPoolStats = useCallback((): InstancedPoolStats | null => {
    return trailPool ? trailPool.getStats() : null;
  }, [trailPool]);

  const InstancedProjectiles = (
    <>
      {InstancedSphereInstances}
      {InstancedBeamInstances}
      {InstancedRocketInstances}
      {reducedMotion ? null : InstancedTrailInstances}
      {chainArcPool.items.map((item, index) => (
        <primitive key={`chain-arc-${index}`} object={item.root} />
      ))}
      {chainLightPool.lights.map((light, index) => (
        <primitive key={`chain-light-${index}`} object={light} />
      ))}
    </>
  );

  return {
    InstancedProjectiles,
    getActiveProjectiles,
    getTrailPoolStats,
    getArcGeometries: () =>
      chainArcPool.items.map((_, index) => ({
        core: chainArcPool.coreGeometries[index],
        glow: chainArcPool.glowGeometries[index],
      })),
  };
};

export type {
  InstancedProjectilesConfig,
  InstancedProjectilesReturn,
  InstancedPoolStats,
  VisualPoolKind,
};
