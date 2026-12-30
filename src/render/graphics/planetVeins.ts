/**
 * "Living energy veins": sparse one-shot light pulses along the planet's own
 * crack lines on the visible surface. This module is the JS oracle for the
 * vein field — the component's fragment shader inlines the same math (shared
 * `TERRAIN_NOISE_GLSL` field plus the shape/fade terms below), so the two
 * must stay in lockstep. Times are in simulation seconds; `t` lets a pulse be
 * sampled at any sim time.
 */

const MIN_BURSTS = 16;
const MAX_BURSTS = 30;

// Polar angle from the north pole, degrees: ground is visible to ~14.8° at
// default framing (~20° pulled back); min stays just past the board rim
// (the board spans 0..~1.4°).
const POLAR_MIN_DEG = 2;
const POLAR_MAX_DEG = 14;

// Timing: the lit window is a fixed LIT_SECONDS (seconds) on a random per-burst
// cycle, so pulses never re-align into a rhythm and only a few glow at once.
const CYCLE_MIN = 12;
const CYCLE_MAX = 28;
const LIT_SECONDS = 4.5;
// The lit window splits into rise (RISE_FRACTION of it), sweep (1.5 s, ending
// at SWEEP_END), and drain — light sweeps centre→rim, then darkness drains
// centre→rim, so the rim holds light longest.
const RISE_FRACTION = 0.1;
const SWEEP_END = 1.5 / LIT_SECONDS;

// Sweep/reveal band width, in fractions of the disc radius.
const SWEEP_BAND = 0.18;

// Drain band width, in disc radii; the front reaches the rim at the end of the
// lit window.
const FADE_BAND = 0.35;

// CRACK_SCALE matches the regolith shaders' world-space sample (world XZ *
// CRACK_SCALE) so the pulse lights exactly the carved cracks; CRACK_SOFTNESS is
// in world units, the same as the regolith's `uCrackWidth`.
const CRACK_SCALE = 1.6;
const CRACK_SOFTNESS = 0.055;

// Core = the channel itself (high power: thin, bright); halo = light diffusing
// through the rock around it. The split gives the pulses depth.
const VEIN_CORE_POWER = 3.0;
const VEIN_HALO_POWER = 1.5;
const VEIN_HALO_STRENGTH = 0.25;

export type VeinBurst = {
  polar: number;
  azimuth: number;
  radius: number;
  cycle: number;
  duty: number;
  phase: number;
};

// `rand` is the per-load random source so tests can re-roll deterministically.
const makeBurst = (rand: () => number): VeinBurst => {
  const polar =
    (POLAR_MIN_DEG + rand() * (POLAR_MAX_DEG - POLAR_MIN_DEG)) * (Math.PI / 180);
  const azimuth = rand() * Math.PI * 2;
  const radius = 4 + rand() * 4;
  const cycle = CYCLE_MIN + rand() * (CYCLE_MAX - CYCLE_MIN);
  // duty = lit / cycle; the lit window keeps a fixed real duration so the
  // sweep always takes the same time.
  const duty = LIT_SECONDS / cycle;
  const phase = rand() * cycle;
  return { polar, azimuth, radius, cycle, duty, phase };
};

// Re-rolled on every level load, so each load gets its own arrangement.
export const getVeinBursts = (rand: () => number = Math.random): VeinBurst[] => {
  const count =
    MIN_BURSTS + Math.floor(rand() * (MAX_BURSTS - MIN_BURSTS + 1));
  const bursts: VeinBurst[] = [];
  for (let i = 0; i < count; i += 1) {
    bursts.push(makeBurst(rand));
  }
  return bursts;
};

// Inlined value-noise fbm, same math as `TERRAIN_NOISE_GLSL`, roughly [-0.5, 0.5].
const fract = (v: number): number => v - Math.floor(v);
const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

const terrainHash = (x: number, y: number): number =>
  fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);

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

// Ported from `planetCrackField` (`TERRAIN_NOISE_GLSL`): thresholded FBM whose
// zero-crossings are thin branching lines (1 on a line, 0 away). Single octave
// stack, no domain warp — keeps the fragment shader cheap under software GL.
const planetCrackField = (x: number, y: number): number => {
  const f = terrainFbm(x, y);
  const line = clamp(1 - Math.abs(f) * 64, 0, 1);
  return line * line;
};

/**
 * Vein shape (0..1) at a burst point. Crack field sampled at the world point
 * (`worldX`, `worldZ` — the same world-space sample the regolith/vein shaders
 * read); `localX`/`localZ` are burst-local coords driving radial distance and
 * reveal, confined to the disc (`radius`). `front` is the outward-sweep
 * position in disc radii (from `computeBurstSweep`); `drainFront` the drain
 * position (from `computeBurstDrain`), both as computed by the shader.
 */
export const computeVeinBurstShape = (
  localX: number,
  localZ: number,
  worldX: number,
  worldZ: number,
  radius: number,
  front: number = 1 + 2 * SWEEP_BAND,
  drainFront: number = 0
): number => {
  const d = Math.hypot(localX, localZ);
  if (d > radius) return 0;
  const dNorm = d / radius;
  const field = planetCrackField(worldX * CRACK_SCALE, worldZ * CRACK_SCALE);
  const soft = smoothstep(0, CRACK_SOFTNESS, field);
  const core = Math.pow(soft, VEIN_CORE_POWER);
  const halo = Math.pow(soft, VEIN_HALO_POWER) * VEIN_HALO_STRENGTH;
  const network = core + halo;
  const edge = 1 - smoothstep(radius * 0.7, radius, d);
  const reveal = smoothstep(
    0,
    1,
    clamp((front - SWEEP_BAND - dNorm) / SWEEP_BAND, 0, 1)
  );
  const drain = 1 - smoothstep(
    0,
    1,
    clamp((drainFront - dNorm) / FADE_BAND, 0, 1)
  );
  // Compose first, cap last: the shader clamps the composed intensity (after
  // edge and drain); clamping the raw network first would discard brightness
  // the edge would have scaled.
  return Math.min(network * reveal * drain * edge, 1);
};

/**
 * Lit progress (0..1) of a burst at sim time `t`: the ignition ramp only (0
 * outside the lit window, quick rise then 1). The sweep and drain derive from
 * the same lit progress so the ports stay in sync.
 */
export const computeBurstPhase = (
  t: number,
  cycle: number,
  duty: number,
  phase: number
): number => {
  const litDuration = cycle * duty;
  // Floor-based wrap to match GLSL `mod` (JS `%` keeps the sign).
  const local = (t - phase) - cycle * Math.floor((t - phase) / cycle);
  if (local >= litDuration) return 0;
  const lit = local / litDuration;
  const riseEnd = RISE_FRACTION;
  if (lit < riseEnd) {
    return smoothstep(0, riseEnd, lit);
  }
  return 1;
};

/**
 * Sweep front position (disc radii) at sim time `t`: 0 at ignition,
 * `1 + SWEEP_BAND` when the leading edge passes the rim (end of sweep), then
 * keeps growing (uncapped) during the fade — the shader's front does the same,
 * so the paths stay identical. 0 outside the lit window.
 */
export const computeBurstSweep = (
  t: number,
  cycle: number,
  duty: number,
  phase: number
): number => {
  const litDuration = cycle * duty;
  const local = (t - phase) - cycle * Math.floor((t - phase) / cycle);
  if (local <= 0 || local >= litDuration) return 0;
  const lit = local / litDuration;
  return clamp((lit / SWEEP_END) * (1 + SWEEP_BAND), 0, Number.POSITIVE_INFINITY);
};

/**
 * Drain front position (disc radii) at sim time `t`: 0 until the sweep
 * finishes (`SWEEP_END`), then grows centre→`1 + FADE_BAND` by the end of the
 * lit window. 0 outside the lit window.
 */
export const computeBurstDrain = (
  t: number,
  cycle: number,
  duty: number,
  phase: number
): number => {
  const litDuration = cycle * duty;
  const local = (t - phase) - cycle * Math.floor((t - phase) / cycle);
  if (local <= 0 || local >= litDuration) return 0;
  const lit = local / litDuration;
  if (lit <= SWEEP_END) return 0;
  return ((lit - SWEEP_END) / (1 - SWEEP_END)) * (1 + FADE_BAND);
};
