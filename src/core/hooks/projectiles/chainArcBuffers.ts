import type { Color } from "three";
import type { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

const ARC_LEG_SEGMENTS = 8;
export const ARC_MAX_LEGS = 4; // tower → primary + up to 3 hops
const ARC_BRANCH_SEGMENTS = 3;
const SEGMENTS_PER_LEG = ARC_LEG_SEGMENTS + ARC_BRANCH_SEGMENTS;
export const ARC_TOTAL_SEGMENTS = SEGMENTS_PER_LEG * ARC_MAX_LEGS;
// Jitter re-roll rate: crackle but not pure noise at 60 fps.
const ARC_FLICKER_HZ = 24;
// Per-leg wobble amplitude (world units), tapered toward the leg's ends.
const ARC_WOBBLE = 0.07;
const ARC_TAIL_LIFT = 0.04;
const ARC_BRANCH_STEP_MIN = 0.06;
const ARC_BRANCH_STEP_MAX = 0.13;
const ARC_BRANCH_UPLIFT = 0.14;

export type ChainArcLeg = {
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
};

// Each leg is written synchronously, then copied into its arc's core and glow.
// Keep the calculations at JS number precision until the final GPU upload.
const vertexCount = ARC_LEG_SEGMENTS + 1;
const vx = new Float64Array(vertexCount);
const vy = new Float64Array(vertexCount);
const vz = new Float64Array(vertexCount);
const positions = new Float32Array(ARC_TOTAL_SEGMENTS * 6);
const colors = new Float32Array(ARC_TOTAL_SEGMENTS * 6);

const writeLeg = (
  leg: ChainArcLeg,
  endX: number,
  endY: number,
  endZ: number,
  time: number,
  index: number
): void => {
  const seedSalt = index * 131 + 7;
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
    const offset = (index * SEGMENTS_PER_LEG + i) * 6;
    positions[offset] = vx[i];
    positions[offset + 1] = vy[i];
    positions[offset + 2] = vz[i];
    positions[offset + 3] = vx[i + 1];
    positions[offset + 4] = vy[i + 1];
    positions[offset + 5] = vz[i + 1];
  }

  // One side branch peels off a mid-leg vertex.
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
    ARC_BRANCH_STEP_MIN + rand() * (ARC_BRANCH_STEP_MAX - ARC_BRANCH_STEP_MIN);
  let bx = vx[base];
  let by = vy[base];
  let bz = vz[base];
  const branchBase = index * SEGMENTS_PER_LEG + ARC_LEG_SEGMENTS;
  for (let s = 0; s < ARC_BRANCH_SEGMENTS; s += 1) {
    const nx = bx + bdx * stepLen * (1 - s * 0.15);
    const ny = by + bdy * stepLen * (1 - s * 0.15);
    const nz = bz + bdz * stepLen * (1 - s * 0.15);
    const offset = (branchBase + s) * 6;
    positions[offset] = bx;
    positions[offset + 1] = by;
    positions[offset + 2] = bz;
    positions[offset + 3] = nx;
    positions[offset + 4] = ny;
    positions[offset + 5] = nz;
    bx = nx;
    by = ny;
    bz = nz;
  }
};

const upload = (geometry: LineSegmentsGeometry, count: number) => {
  // The start and end attributes share a stride-6 interleaved buffer.
  const start = geometry.getAttribute("instanceStart");
  const colorStart = geometry.getAttribute("instanceColorStart");
  start.array.set(positions);
  colorStart.array.set(colors);
  start.needsUpdate = true;
  colorStart.needsUpdate = true;
  geometry.instanceCount = count;
};

export type ChainArcBuffers = {
  core: LineSegmentsGeometry;
  glow: LineSegmentsGeometry;
  color: Color;
  legs: ChainArcLeg[];
  legCount: number;
};

export const writeArcBuffers = (
  arc: ChainArcBuffers,
  headX: number,
  headY: number,
  headZ: number,
  time: number,
  brightness = 1
): void => {
  for (let i = 0; i < arc.legCount; i++) {
    const leg = arc.legs[i];
    if (i === arc.legCount - 1) {
      writeLeg(leg, headX, headY, headZ, time, i);
    } else {
      writeLeg(leg, leg.endX, leg.endY, leg.endZ, time, i);
    }
  }
  // A reused slot must never show the previous bolt's extra legs.
  const count = arc.legCount * SEGMENTS_PER_LEG;
  positions.fill(0, count * 6);
  const legRootDim = 0.45;
  const branchDim = 0.3;
  for (let i = 0; i < ARC_TOTAL_SEGMENTS; i++) {
    const inLeg = i % SEGMENTS_PER_LEG;
    const mix =
      inLeg >= ARC_LEG_SEGMENTS
        ? branchDim
        : legRootDim + ((1 - legRootDim) * (inLeg + 1)) / ARC_LEG_SEGMENTS;
    const offset = i * 6;
    colors[offset] = colors[offset + 3] = arc.color.r * mix * brightness;
    colors[offset + 1] = colors[offset + 4] = arc.color.g * mix * brightness;
    colors[offset + 2] = colors[offset + 5] = arc.color.b * mix * brightness;
  }
  upload(arc.core, count);
  upload(arc.glow, count);
};
