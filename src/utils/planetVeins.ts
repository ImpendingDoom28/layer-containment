/**
 * The "living energy veins" effect: small one-shot vein pulses at randomised
 * positions on the visible planet surface. Each pulse is the short vein
 * network — the planet's own crack lines (`planetCrackField`, the same recessed
 * cuts the regolith shaders carve) — lit as a wave of light sweeps outward from
 * the centre to the rim, and the whole thing fades out on a per-burst cycle —
 * sparse, scattered, one-shot pulses instead of a continuous crawling web. The
 * light appears only on and around the cracks (there is no separate glow at a
 * centre point), so the energy reads as following the rock's fractures, not
 * painted on top of it.
 *
 * This is the single source of truth for the field's shape and timing. The
 * component's fragment shader inlines the same math (the shared
 * `TERRAIN_NOISE_GLSL` field plus the shape/fade terms below), so the
 * rendered veins and this JS port can never drift apart — the unit test pins
 * the port's properties (bursts stay on the visible surface band, one-shot
 * asymmetric fades, filament-shaped networks, the outward sweep). Positions,
 * sizes and timings are rolled per level load (`getVeinBursts`), so every
 * load gets its own arrangement. The component animates the simulation
 * clock; the functions take a `t` so the same pulse can be sampled at any
 * simulation time.
 */

// Burst count: a sparse field of one-shot pulses across the visible hemisphere.
const MIN_BURSTS = 16;
const MAX_BURSTS = 30;

// The visible band of the surface, in polar angle from the north pole (the
// board): the camera orbits close to the surface, so the ground is visible
// out to ~14.8° at the default framing and ~20° fully pulled back (beyond
// the limb is space, not ground). The minimum stays just past the board rim
// (the board spans 0..~1.4°); placement is uniform across the band, so the
// pulses read as scattered across the visible surface.
const POLAR_MIN_DEG = 2;
const POLAR_MAX_DEG = 14;

// One-shot pulse timing: each burst stays lit for a fixed, short window
// (seconds) on its per-burst cycle, then is dark until its next cycle. The
// cycle length is random per burst so the pulses never re-align into a
// rhythm, and the lit window is a low fraction of it, so only a few pulses
// are lit at any moment — the surface mostly glows in the dark.
const CYCLE_MIN = 12;
const CYCLE_MAX = 28;
const LIT_SECONDS = 4.5;
// The pulse is one-shot: it rises quickly, the light then sweeps outward
// from the centre (the energy leaving the core), and finally it drains away —
// the darkness starts at the centre and travels outward to the rim, so the
// outermost cracks hold the light the longest and each flash reads as a
// single event losing its power rather than a steady glow. The LIT_SECONDS
// window splits into the rise (RISE_FRACTION of it), the sweep (1.5 s, ending
// at SWEEP_END of it), and the rest — the drain.
const RISE_FRACTION = 0.1;
const SWEEP_END = 1.5 / LIT_SECONDS;

// The pulse rises from inside the planet: the channel network is revealed as
// a wave of light sweeps outward from the centre to the disc rim over the
// sweep part of the lit window (the front is softened by the band, in
// fractions of the disc radius). There is no separate source glow at the
// centre — the light appears only on and around the cracks.
const SWEEP_BAND = 0.18;

// The fade-out drains radially: a dark front starts at the centre at the end
// of the sweep and travels outward to the rim (softened over FADE_BAND disc
// radii), so a point keeps its light until the front reaches it — the centre
// goes dark first, the edges last. The front reaches the rim at the end of the
// lit window.
const FADE_BAND = 0.35;

// The network is the planet's crack field (`planetCrackField` in
// `terrainNoise`), sampled in the same world-space scale as the regolith
// shaders (world XZ * CRACK_SCALE), so the pulse lights exactly the cracks
// the surface carved. The field is softened over CRACK_SOFTNESS (in world
// units, the same units as the regolith's `uCrackWidth`) so the glow reads
// as light diffusing through the regolith around the channel, not a hard
// line.
const CRACK_SCALE = 1.6;
const CRACK_SOFTNESS = 0.055;

// The network's brightness layers: the `core` is the channel itself (a high
// power keeps it thin and bright), the `halo` the light diffusing through the
// rock around it (a low power, dim). The core+halo split is what gives the
// pulses their depth.
const VEIN_CORE_POWER = 3.0;
const VEIN_HALO_POWER = 1.5;
const VEIN_HALO_STRENGTH = 0.25;

// Per-load randomness: every level load rolls a fresh burst set (positions,
// sizes, timings), so the veins read as randomised locations, not a fixed
// layout.
export type VeinBurst = {
  polar: number;
  azimuth: number;
  radius: number;
  cycle: number;
  duty: number;
  phase: number;
};

// A random one-shot vein pulse. `rand` is the per-load random source so the
// same burst set can be re-rolled deterministically in tests.
const makeBurst = (rand: () => number): VeinBurst => {
  const polar =
    (POLAR_MIN_DEG + rand() * (POLAR_MAX_DEG - POLAR_MIN_DEG)) * (Math.PI / 180);
  const azimuth = rand() * Math.PI * 2;
  const radius = 4 + rand() * 4;
  const cycle = CYCLE_MIN + rand() * (CYCLE_MAX - CYCLE_MIN);
  // The lit window has a fixed real duration (LIT_SECONDS) so the outward
  // sweep always takes the same time; the cycle is the (random) spacing
  // between pulses, so duty = lit / cycle.
  const duty = LIT_SECONDS / cycle;
  const phase = rand() * cycle;
  return { polar, azimuth, radius, cycle, duty, phase };
};

// The randomised set of one-shot vein pulses for a level load: a random count
// (16..30) of bursts, each with a random position on the visible surface band
// (uniform across it), size, and cycle. The component re-rolls this on every
// level load.
export const getVeinBursts = (rand: () => number = Math.random): VeinBurst[] => {
  const count =
    MIN_BURSTS + Math.floor(rand() * (MAX_BURSTS - MIN_BURSTS + 1));
  const bursts: VeinBurst[] = [];
  for (let i = 0; i < count; i += 1) {
    bursts.push(makeBurst(rand));
  }
  return bursts;
};

// The noise field, inlined (the same math as `TERRAIN_NOISE_GLSL`): a value
// noise fbm, roughly within [-0.5, 0.5].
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

// The crack field, ported from `planetCrackField` (in `TERRAIN_NOISE_GLSL`):
// a thresholded FBM whose zero-crossings are thin branching lines — the line
// mask (1 on a line, 0 away). Kept to a single FBM octave stack (no domain
// warp) so the fragment shader stays cheap under software GL.
const planetCrackField = (x: number, y: number): number => {
  const f = terrainFbm(x, y);
  const line = clamp(1 - Math.abs(f) * 64, 0, 1);
  return line * line;
};

/**
 * The vein shape (0..1) at a point of a burst: the planet's crack network
 * (`planetCrackField`, sampled at the world-space point `worldX`, `worldZ` in
 * the surface's own units — the same world-space sample the regolith and vein
 * shaders read, so the oracle reproduces the shader's field), confined to the
 * disc (scaled by `radius`, measured from the burst-local coordinates
 * `localX`, `localZ`). The network is a bright thin core over a wide dim halo
 * (the light diffusing through the rock around the channel), which is what
 * gives the pulses their depth — and because it *is* the carved crack field,
 * the glow rides exactly through the surface's recesses. There is no separate
 * source glow at the centre: the light appears only on and around the cracks.
 * `front` is the outward-sweep position (in disc radii, from
 * `computeBurstSweep`): the channel network is revealed up to the leading edge
 * (at `front - SWEEP_BAND`, softened over `SWEEP_BAND` — fully revealed below
 * it, fully dark at `front`), so the pulse reads as a wave of light travelling
 * out along the crack lines, not as a patch fading in. `drainFront` is the
 * fade-out's radial position (in disc radii, from `computeBurstDrain`): the
 * light drains from the centre outward, so a point keeps its light until the
 * drain front reaches it (softened over `FADE_BAND` — fully lit below
 * `drainFront`, fully dark at `drainFront + FADE_BAND`). The centre
 * goes dark first, the edges last.
 */
export const computeVeinBurstShape = (
  localX: number,
  localZ: number,
  // The world-space sample point for the crack field (the shader samples
  // `vWorldPos.xz`, so the oracle takes the world position explicitly — the
  // burst-local coordinates above only drive the radial distance and the
  // reveal, not where the crack network is read from).
  worldX: number,
  worldZ: number,
  radius: number,
  // The fully-revealed state (the sweep's leading edge has passed the rim):
  // the front plus one more band of softness.
  front: number = 1 + 2 * SWEEP_BAND,
  // The drain position: 0 before the fade starts (nothing has drained yet, so
  // the whole revealed network is lit — the same value the shader feeds during
  // the sweep); it grows to 1 + FADE_BAND by the end of the lit window, when
  // even the rim has drained.
  drainFront: number = 0
): number => {
  const d = Math.hypot(localX, localZ);
  if (d > radius) return 0;
  const dNorm = d / radius;
  // The crack field, softened over CRACK_SOFTNESS (in the surface's units) so
  // the glow reads as light diffusing through the regolith around the
  // channel: the raw line mask is a hard 1 on a line; squaring the soft mask
  // keeps the channel thin while the halo power spreads the light around it.
  const field = planetCrackField(worldX * CRACK_SCALE, worldZ * CRACK_SCALE);
  const soft = smoothstep(0, CRACK_SOFTNESS, field);
  const core = Math.pow(soft, VEIN_CORE_POWER);
  const halo = Math.pow(soft, VEIN_HALO_POWER) * VEIN_HALO_STRENGTH;
  const network = core + halo;
  // Soft edge: the shape fades to zero at the disc rim so there is no hard
  // circle around the burst.
  const edge = 1 - smoothstep(radius * 0.7, radius, d);
  // Outward reveal: the channel is visible up to the sweep front's leading
  // edge (front - SWEEP_BAND), softened over the band — the exact reveal the
  // shader computes from the same `front`, so the two ports never drift.
  const reveal = smoothstep(
    0,
    1,
    clamp((front - SWEEP_BAND - dNorm) / SWEEP_BAND, 0, 1)
  );
  // The radial drain: the light leaves from the centre outward. A point is
  // fully lit while the drain front is still short of it, and drains to zero
  // once the front has passed (softened over FADE_BAND) — the exact drain the
  // shader computes from the same `drainFront`. Before the fade starts
  // (drainFront 0) nothing has drained, so the whole revealed network is lit.
  const drain = 1 - smoothstep(
    0,
    1,
    clamp((drainFront - dNorm) / FADE_BAND, 0, 1)
  );
  // Compose first, cap last: the network (core + halo) can exceed 1, and the
  // shader only clamps the composed intensity (after the edge attenuation and
  // the drain), so the edge is applied before the clamp here too — clamping the
  // raw network first would discard brightness the edge would have scaled.
  return Math.min(network * reveal * drain * edge, 1);
};

/**
 * The lit progress (0..1) of a burst at simulation time `t`: zero most of the
 * cycle, then within the lit window (a `duty` fraction of the cycle) a quick
 * rise to 1 that holds for the rest of the window. The fade-out is no longer a
 * uniform brightness envelope — it is the radial drain (see
 * `computeBurstDrain`), so this is just the ignition ramp. The outward sweep
 * and the drain are derived from the same lit progress, so the ports stay in
 * sync. The cycle length and phase are per-burst (randomised), so the pulses
 * are scattered in time as well as space.
 */
export const computeBurstPhase = (
  t: number,
  cycle: number,
  duty: number,
  phase: number
): number => {
  const litDuration = cycle * duty;
  // GLSL's `mod` wraps a negative offset to the previous cycle (JS's `%`
  // keeps the sign), so match it with a floor-based wrap.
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
 * The outward-sweep position (in disc radii) of a burst's channel at
 * simulation time `t`: the wave of light's position as the shader's `front`
 * feeds the reveal (the leading edge is at `front - SWEEP_BAND`). It starts
 * at 0 at the centre as the pulse ignites, reaches `1 + SWEEP_BAND` when the
 * leading edge has passed the rim (at the end of the sweep, `SWEEP_END` of the
 * lit window), and then keeps growing past it during the fade-out (the leading
 * edge keeps travelling while the whole disc fades — the shader's front does
 * the same, so the two ports stay identical during the fade). It is 0 outside
 * the lit window (dark). The reveal is softened over `SWEEP_BAND` disc
 * radii, so the front reads as a soft travelling glow rather than a hard
 * ring.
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
  // The same `front` the shader feeds to the reveal (the leading edge is at
  // `front - SWEEP_BAND`): it is 0 at the centre at ignition, reaches
  // 1 + SWEEP_BAND when the leading edge has passed the rim (at the end of
  // the sweep), and keeps growing past it during the fade-out (the shader's
  // front does too — the leading edge travels beyond the rim while the whole
  // disc fades). The reveal's lower clamp keeps the centre lit from
  // ignition (the front is never negative); there is no upper cap, so the
  // JS and shader paths stay identical during the fade.
  return clamp((lit / SWEEP_END) * (1 + SWEEP_BAND), 0, Number.POSITIVE_INFINITY);
};

/**
 * The radial fade position (in disc radii) of a burst's drain at simulation
 * time `t`: the darkness that eats the pulse from the centre outward. It is 0
 * until the sweep has finished (the front reaches the rim at `SWEEP_END` of the
 * lit window), then grows from the centre to `1 + FADE_BAND` by the end of the
 * lit window, when even the rim has drained (the shader feeds the same value
 * to the drain, softened over `FADE_BAND`, so a point keeps its light until the
 * front reaches it — the centre goes dark first, the edges last). It is 0
 * outside the lit window (dark).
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
  // The drain front travels from the centre (at the sweep's end) to past the
  // rim (at the end of the lit window), softened over FADE_BAND so the leading
  // edge reads as a soft travelling darkness rather than a hard ring.
  return ((lit - SWEEP_END) / (1 - SWEEP_END)) * (1 + FADE_BAND);
};
