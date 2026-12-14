import { describe, expect, it } from "vitest";

import {
  computeBurstPhase,
  computeBurstSweep,
  computeVeinBurstShape,
  getVeinBursts,
} from "./planetVeins";

// A deterministic random source (so the burst-set tests are reproducible).
const lcg = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
};

describe("getVeinBursts", () => {
  it("returns a randomised set of bursts (16..30)", () => {
    for (let i = 0; i < 20; i += 1) {
      const bursts = getVeinBursts();
      expect(bursts.length).toBeGreaterThanOrEqual(16);
      expect(bursts.length).toBeLessThanOrEqual(30);
    }
  });

  it("keeps bursts on the visible surface band with random sizes and timings", () => {
    const bursts = getVeinBursts(lcg(1));
    for (const b of bursts) {
      // Just past the board rim (2°) and within the visible band (14°).
      expect(b.polar).toBeGreaterThanOrEqual((2 * Math.PI) / 180);
      expect(b.polar).toBeLessThan((14 * Math.PI) / 180);
      expect(b.azimuth).toBeGreaterThanOrEqual(0);
      expect(b.azimuth).toBeLessThan(Math.PI * 2);
      expect(b.radius).toBeGreaterThanOrEqual(4);
      expect(b.radius).toBeLessThan(8);
      expect(b.cycle).toBeGreaterThanOrEqual(12);
      expect(b.cycle).toBeLessThan(28);
      // The lit window has a fixed real duration (3.5 s), so duty = lit /
      // cycle, bounded by the cycle range.
      expect(b.duty).toBeGreaterThanOrEqual(3.5 / 28);
      expect(b.duty).toBeLessThan(3.5 / 12);
      expect(b.phase).toBeGreaterThanOrEqual(0);
      expect(b.phase).toBeLessThan(b.cycle);
    }
  });

  it("is deterministic per seed and differs per roll (randomised locations)", () => {
    const a = getVeinBursts(lcg(7));
    const b = getVeinBursts(lcg(7));
    const c = getVeinBursts(lcg(8));
    // Same seed: the same burst set.
    expect(a).toEqual(b);
    // Different seed: a different arrangement (positions or timings differ).
    expect(a.some((x, i) => x.polar !== c[i].polar || x.azimuth !== c[i].azimuth || x.radius !== c[i].radius)).toBe(true);
  });
});

describe("computeVeinBurstShape", () => {
  const R = 10;

  it("is zero outside the burst disc", () => {
    for (let i = 0; i < 500; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const d = R * (1.01 + Math.random());
      const lx = d * Math.cos(angle);
      const lz = d * Math.sin(angle);
      expect(computeVeinBurstShape(lx, lz, lx, lz, R)).toBe(0);
    }
  });

  it("is bounded within [0, 1] and is a filament network (not a flat disc)", () => {
    let min = 1;
    let max = -1;
    let lit = 0;
    const samples = 4000;
    for (let i = 0; i < samples; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const d = Math.random() * R * 0.95;
      const lx = d * Math.cos(angle);
      const lz = d * Math.sin(angle);
      const value = computeVeinBurstShape(lx, lz, lx, lz, R);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      min = Math.min(min, value);
      max = Math.max(max, value);
      // "Lit" = bright enough to read as a filament (above the dim halo
      // floor): the fraction of the disc the vein channels actually cover.
      if (value > 0.05) lit += 1;
    }
    // The burst is a vein network: the dim floor is only the source glow
    // (fading toward the rim), the bright filaments cover a
    // sparse-but-substantial fraction, and the brightest veins are clearly
    // brighter (structure, not a flat fill).
    expect(min).toBeLessThan(0.01);
    expect(max).toBeGreaterThan(0.1);
    expect(lit / samples).toBeGreaterThan(0.05);
    expect(lit / samples).toBeLessThan(0.9);
  });

  it("fades to zero at the disc rim (soft edge, no hard circle)", () => {
    // The shape is zero just inside the rim while it is nonzero at the
    // centre (a soft falloff, not a step edge).
    let centreMax = 0;
    for (let i = 0; i < 2000; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const d = Math.random() * R * 0.3;
      const lx = d * Math.cos(angle);
      const lz = d * Math.sin(angle);
      centreMax = Math.max(centreMax, computeVeinBurstShape(lx, lz, lx, lz, R));
    }
    expect(centreMax).toBeGreaterThan(0);

    let rimMax = 0;
    for (let i = 0; i < 2000; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const d = R * (0.98 + Math.random() * 0.019);
      const lx = d * Math.cos(angle);
      const lz = d * Math.sin(angle);
      rimMax = Math.max(rimMax, computeVeinBurstShape(lx, lz, lx, lz, R));
    }
    expect(rimMax).toBeLessThan(0.05);
  });

  it("reveals the channel outward from the centre (rising from a point inside)", () => {
    // The max shape value out in the outer disc (beyond the source glow's
    // reach), for a given sweep front.
    const maxOuter = (front: number): number => {
      let max = 0;
      const samples = 2000;
      for (let i = 0; i < samples; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const d = R * (0.6 + Math.random() * 0.35);
        const lx = d * Math.cos(angle);
        const lz = d * Math.sin(angle);
        max = Math.max(max, computeVeinBurstShape(lx, lz, lx, lz, R, front));
      }
      return max;
    };

    // At ignition (front = 0) only the source glow is lit: the centre is
    // bright while the outer disc is dark (no channel yet).
    expect(computeVeinBurstShape(0, 0, 0, 0, R, 0)).toBeGreaterThan(0.4);
    expect(maxOuter(0)).toBeLessThan(0.08);

    // Once the front has passed the rim (fully revealed), the channel is
    // present out near the rim again (the wave of light swept outward).
    expect(maxOuter(1 + 2 * 0.18)).toBeGreaterThan(0.1);
  });
});

describe("computeBurstSweep", () => {
  const cycle = 20;
  const duty = 0.4;
  const phase = 5;

  it("is zero outside the burst's lit window", () => {
    expect(computeBurstSweep(phase, cycle, duty, phase)).toBe(0);
    expect(computeBurstSweep(phase + 0.5 * cycle, cycle, duty, phase)).toBe(0);
    expect(computeBurstSweep(0, cycle, duty, phase)).toBe(0);
  });

  it("sweeps outward: 0 at ignition, keeps growing past the rim during the fade", () => {
    const litDuration = cycle * duty;
    // Just after ignition the front sits at the centre.
    expect(computeBurstSweep(phase + 0.01, cycle, duty, phase)).toBeLessThan(0.05);
    // It is monotonic over the lit window (the front only moves outward).
    let prev = 0;
    for (let i = 0; i <= 200; i += 1) {
      const v = computeBurstSweep(phase + (i / 200) * litDuration * 0.999, cycle, duty, phase);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
    // The sweep ends at SWEEP_END of the lit window: the front has grown to
    // 1 + SWEEP_BAND (the soft edge just touching the rim), and it keeps
    // growing through the fade — the same uncapped front the shader feeds
    // to the reveal.
    const sweepEnd = 1.5 / 3.5; // of the lit window
    expect(
      computeBurstSweep(phase + sweepEnd * litDuration, cycle, duty, phase)
    ).toBeCloseTo(1 + 0.18, 5);
    expect(computeBurstSweep(phase + 0.9 * litDuration, cycle, duty, phase)).toBeGreaterThan(1 + 0.18);
    // And it is dark again after the lit window.
    expect(computeBurstSweep(phase + litDuration + 0.01, cycle, duty, phase)).toBe(0);
  });

  it("keeps the outer channel revealed during the fade (matches the shader's front)", () => {
    // The shader computes front = (lit / SWEEP_END) * (1 + SWEEP_BAND) with
    // no upper cap, and reveal over (front - band - dNorm). At a fading time
    // the front keeps travelling past the rim, so the outer channel stays
    // fully revealed while the whole disc fades. The JS port must give the
    // same composed shape — a capped front (stopped at 1) would go dark out
    // there.
    const cycleT = 20;
    const dutyT = 3.5 / cycleT; // a 3.5 s lit window
    const phaseT = 5;
    const t = 7; // local 2 s → lit 0.571, past the sweep end (0.4286): fading
    const litDuration = cycleT * dutyT;
    const lit = (t - phaseT) / litDuration;
    expect(lit).toBeGreaterThan(1.5 / 3.5);
    const front = computeBurstSweep(t, cycleT, dutyT, phaseT);
    // The front is the shader's uncapped front (still past the rim).
    expect(front).toBeCloseTo((lit / (1.5 / 3.5)) * (1 + 0.18), 10);
    expect(front).toBeGreaterThan(1 + 0.18);

    // The shape at a set of sample points out in the outer band (beyond the
    // source glow's reach), for a given front.
    const R = 6;
    const points = Array.from({ length: 2000 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const d = R * (0.9 + Math.random() * 0.08);
      return [d * Math.cos(angle), d * Math.sin(angle)] as const;
    });
    const atFront = (f: number): number[] =>
      points.map(([x, z]) => computeVeinBurstShape(x, z, x, z, R, f));
    const maxOf = (v: number[]): number => Math.max(...v);
    // At the fading front the outer channel is fully revealed — the same
    // shape as the fully-revealed state, so the leading edge has travelled
    // past the rim while the disc fades. An over-capped port (front stopped
    // at 1) would not be fully revealed out there, and its max outer value
    // would be dimmer too (only the dim source glow remains at the rim).
    expect(atFront(front)).toEqual(atFront(Number.POSITIVE_INFINITY));
    expect(maxOf(atFront(front))).toBeGreaterThan(maxOf(atFront(1)));
  });

  it("wraps to the previous cycle for t before the phase (matches the shader's mod)", () => {
    // A sample before the phase wraps into the previous cycle's lit window:
    // t = 1 → local 3 s → lit 0.857, well past the sweep end, so the front
    // is fully out (past 1, still growing).
    expect(computeBurstSweep(1, 20, 3.5 / 20, 18)).toBeGreaterThan(1 + 0.18);
    // A mid-sweep sample that wraps too (t = -1 → local 1 s → lit 0.286,
    // in the middle of the sweep) is neither at the centre nor fully out.
    const mid = computeBurstSweep(-1, 20, 3.5 / 20, 18);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    // And a sample that wraps into the previous cycle's dark tail is dark.
    expect(computeBurstSweep(8, 20, 3.5 / 20, 18)).toBe(0);
  });

  it("is periodic with the burst's cycle", () => {
    const at = (t: number): number => computeBurstSweep(t, cycle, duty, phase);
    for (let i = 1; i <= 3; i += 1) {
      expect(at(phase + i * cycle + 2)).toBeCloseTo(at(phase + 2), 5);
    }
  });
});

describe("computeBurstPhase", () => {
  const cycle = 20;
  const duty = 0.4;
  const phase = 5;

  it("is zero outside the burst's lit window", () => {
    // Well before and after the pulse (and after its lit fraction ends) the
    // burst is dark.
    expect(computeBurstPhase(0, cycle, duty, phase)).toBe(0);
    expect(computeBurstPhase(phase + 0.5 * cycle, cycle, duty, phase)).toBe(0);
    expect(computeBurstPhase(phase + 0.9 * cycle, cycle, duty, phase)).toBe(0);
  });

  it("is a one-shot pulse: quick rise, full-brightness sweep, long fade", () => {
    // Scan the pulse over its lit window (the duty fraction of the cycle).
    const litDuration = cycle * duty;
    const N = 400;
    const samples: number[] = [];
    for (let i = 0; i <= N; i += 1) {
      samples.push(computeBurstPhase(phase + (i / N) * litDuration, cycle, duty, phase));
    }
    // It holds at full brightness (a plateau at 1 while the light sweeps
    // outward).
    expect(Math.max(...samples)).toBe(1);
    // Quick rise: it reaches half brightness within the first quarter of the
    // lit window.
    const firstLit = samples.findIndex((v) => v >= 0.5);
    expect(firstLit).toBeGreaterThan(0);
    expect(firstLit).toBeLessThan(0.25 * N);
    // Long fade: it is still at half brightness well into the lit window
    // (the fade is the longest part of the envelope).
    const lastLit = N - [...samples].reverse().findIndex((v) => v >= 0.5);
    expect(lastLit).toBeGreaterThan(0.6 * N);
    // And it ends dark (a one-shot flash, not a steady glow).
    expect(samples[N]).toBe(0);
    // The pulse is a sparse fraction of the cycle (most of the cycle is dark).
    const wholeCycle: number[] = [];
    for (let i = 0; i <= 400; i += 1) {
      wholeCycle.push(computeBurstPhase(phase + (i / 400) * cycle, cycle, duty, phase));
    }
    const litFraction = wholeCycle.filter((v) => v >= 0.5).length / wholeCycle.length;
    expect(litFraction).toBeGreaterThan(0.15);
    expect(litFraction).toBeLessThan(0.6);
  });

  it("wraps to the previous cycle for t before the phase (matches the shader's mod)", () => {
    // GLSL's `mod` wraps a negative offset into the previous cycle, so a
    // sample before the phase falls into the tail of the pulse that started
    // in the previous cycle (the JS `%` would have kept the sign and gone
    // dark instead).
    expect(computeBurstPhase(1, 20, 0.5, 18)).toBe(1);
    // And a sample that wraps into the previous cycle's dark tail is dark.
    expect(computeBurstPhase(8, 20, 0.5, 18)).toBe(0);
  });

  it("is periodic with the burst's cycle (the pulse repeats on its own clock)", () => {
    const at = (t: number): number => computeBurstPhase(t, cycle, duty, phase);
    for (let i = 1; i <= 3; i += 1) {
      expect(at(phase + i * cycle + 3)).toBeCloseTo(at(phase + 3), 5);
    }
  });
});
