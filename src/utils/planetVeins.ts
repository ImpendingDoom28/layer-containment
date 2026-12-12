/**
 * The "living energy veins" field: a thresholded, drifting noise network laid
 * on the exposed planet surface (the regolith ring around the board) so the
 * area behind/around the field reads as the planet being powered — faint cyan
 * veins that pulse and crawl.
 *
 * This is the single source of truth for the field's shape. The component's
 * fragment shader inlines the same math (the shared `TERRAIN_NOISE_GLSL` field
 * plus the band/flow terms below), so the rendered veins and this JS port can
 * never drift apart — the unit test pins the port's properties (the veins sit
 * just outside the board, fade past the halo edge, and form a non-trivial
 * connected network). The component animates `uTime`; this function takes a
 * `t` so the same field can be sampled at any simulation time.
 */

// The band's radial window, in flat-field (x, z) distance from the board
// center. The board spans [-boardHalf, boardHalf] per axis, so the veins start
// just outside the rim (`inner`) and fade out over a halo whose width scales
// with the board (`outer`). `fade` is the ramp width at each edge.
export const getVeinBand = (boardHalf: number): {
  inner: number;
  outer: number;
  fade: number;
} => {
  return {
    inner: boardHalf * 1.03,
    outer: boardHalf * 1.45,
    fade: boardHalf * 0.14,
  };
};

// Field tuning. `VEIN_SCALE` sets the vein density; `VEIN_SHARP`/`VEIN_POWER`
// carve the noise's zero-crossings into thin filaments (only the near-zero
// isolines glow, and higher power makes them thinner); `CLUSTER_SCALE` is a
// low-frequency patchiness so the veins gather in organic clusters instead of
// covering the ring uniformly.
const VEIN_SCALE = 0.55;
const VEIN_SHARP = 4.2;
const VEIN_POWER = 7.0;
const CLUSTER_SCALE = 0.16;

// The crawling-light wave: `FLOW_K` stretches the wave over the field value,
// `FLOW_A` adds a slow swirl around the board, and `FLOW_SPEED` is the crawl
// speed (field phases per second). Kept slow so the veins read as breathing,
// not strobing.
const FLOW_K = 6.0;
const FLOW_A = 2.0;
const FLOW_SPEED = 0.45;

// The static part of the wave's brightness envelope (0..1): the veins carry a
// low base glow plus a pulsing term, so they never go fully dark.
const BASE_GLOW = 0.32;

const fract = (v: number): number => v - Math.floor(v);
const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

// The JS port of `terrainHash` (the first line of `TERRAIN_NOISE_GLSL`).
const terrainHash = (x: number, y: number): number =>
  fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);

// The JS port of `terrainValueNoise` (the second function of
// `TERRAIN_NOISE_GLSL`).
const terrainValueNoise = (x: number, y: number): number => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const c00 = terrainHash(ix, iy);
  const c10 = terrainHash(ix + 1, iy);
  const c01 = terrainHash(ix, iy + 1);
  const c11 = terrainHash(ix + 1, iy + 1);
  const mixX0 = c00 + (c10 - c00) * ux;
  const mixX1 = c01 + (c11 - c01) * ux;
  return mixX0 + (mixX1 - mixX0) * uy - 0.5;
};

// The JS port of `terrainFbm` (the third function of `TERRAIN_NOISE_GLSL`):
// three octaves, roughly within [-0.5, 0.5].
const terrainFbm = (x: number, y: number): number => {
  let v = 0;
  let a = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < 3; i += 1) {
    v += a * terrainValueNoise(px, py);
    px = px * 2.13 + 11.7;
    py = py * 2.13 + 11.7;
    a *= 0.5;
  }
  return v;
};

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * The vein brightness (0..1) at a flat-field point, at simulation time `t`.
 *
 * Zero inside the board rim and past the halo edge (the radial window), and
 * nonzero only where the shared noise field crosses near zero (the vein
 * network) inside that window — the network is continuous, so the veins read
 * as a connected web rather than scattered dots. `t` drives the crawling
 * light; pass `0` for the static pose (reduced motion / the showcase).
 */
export const computeVeinIntensity = (
  flatX: number,
  flatZ: number,
  boardHalf: number,
  t: number
): number => {
  const { inner, outer, fade } = getVeinBand(boardHalf);
  const r = Math.hypot(flatX, flatZ);
  const radial =
    smoothstep(inner, inner + fade, r) *
    (1 - smoothstep(outer - fade, outer, r));
  if (radial <= 0) return 0;

  const f = terrainFbm(flatX * VEIN_SCALE, flatZ * VEIN_SCALE);
  const veins = Math.pow(clamp(1 - Math.abs(f) * VEIN_SHARP, 0, 1), VEIN_POWER);
  const cluster = 0.5 + 0.5 * terrainFbm(flatX * CLUSTER_SCALE, flatZ * CLUSTER_SCALE);
  const network = veins * cluster;
  if (network <= 0) return 0;

  const angle = Math.atan2(flatZ, flatX);
  const flow = 0.5 + 0.5 * Math.sin(f * FLOW_K + angle * FLOW_A - t * FLOW_SPEED);
  return network * radial * (BASE_GLOW + (1 - BASE_GLOW) * flow);
};
