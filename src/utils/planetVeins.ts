/**
 * The "living energy veins" field: a thresholded, drifting noise network laid
 * on the exposed planet surface (everything visible above the board — the whole
 * sphere up to the horizon) so the planet reads as being powered: faint cyan
 * veins that pulse and crawl.
 *
 * This is the single source of truth for the field's shape. The component's
 * fragment shader inlines the same math (the shared `TERRAIN_NOISE_GLSL` field
 * plus the fade/flow terms below), so the rendered veins and this JS port can
 * never drift apart — the unit test pins the port's properties (no veins on the
 * board, the web covers a non-trivial share of the surface, fades toward the
 * horizon, and animates). The field is sampled at a random per-load offset
 * (`getVeinFieldOffset`), so every level gets a different vein network. The
 * component animates `uTime`; this function takes a `t` so the same field can
 * be sampled at any simulation time.
 */

import { GROUND_SIZE_RADIUS_FACTOR } from "./planetSurfaceMapping";

// The board's rim fade: the veins start just outside the rim (`inner`, a hair
// past the board so they never touch the tiles) and ramp in over `fade`.
export const getVeinFade = (boardHalf: number): {
  inner: number;
  fade: number;
} => {
  return {
    inner: boardHalf * 1.03,
    fade: boardHalf * 0.14,
  };
};

// The horizon fade, in the surface normal's up component (1 at the north pole,
// 0 at the horizon): the veins cover the whole visible hemisphere and dissolve
// right at the horizon, so nothing hard-edged sits where the sphere ends.
const POLAR_FADE_START = 0.1;
const POLAR_FADE_END = 0.02;

// Field tuning. `VEIN_SCALE` sets the vein density; `VEIN_SHARP`/`VEIN_POWER`
// carve the noise's zero-crossings into thin filaments (only the near-zero
// isolines glow, and higher power makes them thinner); `CLUSTER_SCALE` is a
// low-frequency patchiness so the veins gather in organic clusters instead of
// covering the surface uniformly.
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

// Master brightness (0..1): the peak vein intensity. Kept low so the network
// reads as a faint, subtle underglow on the regolith rather than a bright
// overlay.
const PEAK_INTENSITY = 0.5;

// Per-load randomness: the field is sampled from a random point in its noise
// space, so each level load gets a different vein network. The offset lives in
// cells of the value-noise lattice (one octave) — large enough that the network
// is recognisably different, small enough that the fbm octaves stay smooth.
export const VEIN_OFFSET_SPREAD = 40;

const fract = (v: number): number => v - Math.floor(v);
const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

// A random per-load sample offset into the vein field (the component rolls a
// fresh pair on every level load).
export const getVeinFieldOffset = (): [number, number] => [
  Math.random() * VEIN_OFFSET_SPREAD,
  Math.random() * VEIN_OFFSET_SPREAD,
];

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

// The surface normal's up component (1 at the north pole, 0 at the horizon) at
// a flat-field point: the gnomonic mapping puts the point at spherical
// elevation phi with flat radius r = radius * tan(phi), so normal.y = cos(phi)
// = radius / sqrt(r^2 + radius^2).
const polarAt = (r: number, radius: number): number =>
  radius / Math.hypot(r, radius);

/**
 * The vein brightness (0..1) at a flat-field point, at simulation time `t`,
 * for the vein network sampled at field offset `offset`.
 *
 * The veins cover the whole visible hemisphere (fading out right at the
 * horizon via `polarAt`) but keep the board rim clean (zero inside `inner`).
 * The brightness is scaled by the low `PEAK_INTENSITY` so the network stays a
 * faint underglow. `t` drives the crawling light; pass `0` for the static pose
 * (reduced motion / the showcase).
 */
export const computeVeinIntensity = (
  flatX: number,
  flatZ: number,
  boardHalf: number,
  t: number,
  offset: [number, number] = [0, 0]
): number => {
  const { inner, fade } = getVeinFade(boardHalf);
  const radius = boardHalf * 2 * GROUND_SIZE_RADIUS_FACTOR;
  const r = Math.hypot(flatX, flatZ);
  const rim = smoothstep(inner, inner + fade, r);
  if (rim <= 0) return 0;

  const f = terrainFbm(
    flatX * VEIN_SCALE + offset[0],
    flatZ * VEIN_SCALE + offset[1]
  );
  const veins = Math.pow(clamp(1 - Math.abs(f) * VEIN_SHARP, 0, 1), VEIN_POWER);
  const cluster =
    0.5 +
    0.5 *
      terrainFbm(
        flatX * CLUSTER_SCALE + offset[0] * 0.4,
        flatZ * CLUSTER_SCALE + offset[1] * 0.4
      );
  const network = veins * cluster;
  if (network <= 0) return 0;

  const angle = Math.atan2(flatZ, flatX);
  const flow = 0.5 + 0.5 * Math.sin(f * FLOW_K + angle * FLOW_A - t * FLOW_SPEED);
  const polar = polarAt(r, radius);
  const horizon = smoothstep(POLAR_FADE_END, POLAR_FADE_START, polar);
  return PEAK_INTENSITY * network * rim * horizon * (BASE_GLOW + (1 - BASE_GLOW) * flow);
};
