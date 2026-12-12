import { describe, expect, it } from "vitest";

import {
  VEIN_OFFSET_SPREAD,
  computeVeinIntensity,
  getVeinFade,
  getVeinFieldOffset,
} from "./planetVeins";

// The board half-extent used throughout: a 20×20 board at tile size 1 spans
// [-10, 10] per axis, so the veins start just outside r = 10 and the visible
// sphere extends out to the horizon at r = radius = 20 * 20 = 400.
const BOARD_HALF = 10;
const RADIUS = BOARD_HALF * 2 * 20;

describe("getVeinFade", () => {
  it("starts just outside the board rim (no veins on the board)", () => {
    const fade = getVeinFade(BOARD_HALF);
    expect(fade.inner).toBeGreaterThan(BOARD_HALF);
    expect(fade.fade).toBeGreaterThan(0);
    expect(fade.fade).toBeLessThan(BOARD_HALF);
  });
});

describe("getVeinFieldOffset", () => {
  it("returns a random offset within the field's spread", () => {
    for (let i = 0; i < 20; i += 1) {
      const [ox, oz] = getVeinFieldOffset();
      expect(ox).toBeGreaterThanOrEqual(0);
      expect(ox).toBeLessThan(VEIN_OFFSET_SPREAD);
      expect(oz).toBeGreaterThanOrEqual(0);
      expect(oz).toBeLessThan(VEIN_OFFSET_SPREAD);
    }
  });

  it("differs per load (randomised veins)", () => {
    // Two loads almost always land at different offsets into the field.
    let distinct = 0;
    for (let i = 0; i < 50; i += 1) {
      const a = getVeinFieldOffset();
      const b = getVeinFieldOffset();
      if (a[0] !== b[0] || a[1] !== b[1]) distinct += 1;
    }
    expect(distinct).toBeGreaterThan(45);
  });
});

describe("computeVeinIntensity", () => {
  it("is zero on the board (inside the inner radius)", () => {
    for (let i = 0; i < 500; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * (BOARD_HALF - 0.2);
      const x = r * Math.cos(angle);
      const z = r * Math.sin(angle);
      expect(computeVeinIntensity(x, z, BOARD_HALF, 1.0)).toBe(0);
    }
  });

  // A point at spherical elevation phi (angle from the north pole, the
  // horizon being phi = 90°) sits at flat radius radius * tan(phi).
  const atElevation = (phiDeg: number, angle: number): [number, number] => {
    const phi = (phiDeg / 180) * Math.PI;
    const r = RADIUS * Math.tan(phi);
    return [r * Math.cos(angle), r * Math.sin(angle)];
  };

  it("is zero at the horizon edge (past the polar fade)", () => {
    // The polar fade completes just short of the horizon (90° elevation), so
    // the last sliver of the visible sphere is dark.
    for (let i = 0; i < 500; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const phi = 89 + Math.random() * 0.8;
      const [x, z] = atElevation(phi, angle);
      expect(computeVeinIntensity(x, z, BOARD_HALF, 1.0)).toBe(0);
    }
  });

  it("reaches the horizon (nonzero near the visible edge)", () => {
    // Just inside the horizon the polar fade is small but nonzero, so the
    // veins push all the way to the rim of the visible sphere.
    let max = 0;
    for (let i = 0; i < 4000; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const phi = 85 + Math.random() * 3;
      const [x, z] = atElevation(phi, angle);
      max = Math.max(max, computeVeinIntensity(x, z, BOARD_HALF, 1.0));
    }
    expect(max).toBeGreaterThan(0);
  });

  it("is bounded within [0, 1]", () => {
    for (let i = 0; i < 2000; i += 1) {
      const x = (Math.random() * 2 - 1) * (RADIUS + 2);
      const z = (Math.random() * 2 - 1) * (RADIUS + 2);
      const value = computeVeinIntensity(x, z, BOARD_HALF, 3.7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it("forms a connected web: a non-trivial share of the visible surface is lit", () => {
    let lit = 0;
    const samples = 20000;
    for (let i = 0; i < samples; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      // Uniform-ish in flat radius out to the horizon (the board rim is
      // excluded by the rim fade, so it simply never lights).
      const r = (BOARD_HALF + 1) + Math.random() * (RADIUS - BOARD_HALF - 1);
      const x = r * Math.cos(angle);
      const z = r * Math.sin(angle);
      if (computeVeinIntensity(x, z, BOARD_HALF, 1.0) > 0.001) lit += 1;
    }
    // The veins are a network, not sparse dots: a solid fraction of the
    // surface is lit (the exact figure depends on the noise field, so this
    // pins the order of magnitude without over-constraining it).
    expect(lit / samples).toBeGreaterThan(0.05);
    expect(lit / samples).toBeLessThan(0.9);
  });

  it("varies over the surface (the web is non-uniform, not a flat glow)", () => {
    const offset = getVeinFieldOffset();
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 6000; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const r = (BOARD_HALF + 2) + Math.random() * (RADIUS * 0.6);
      const value = computeVeinIntensity(
        r * Math.cos(angle),
        r * Math.sin(angle),
        BOARD_HALF,
        1.0,
        offset
      );
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    // Real contrast: the brightest veins are clearly brighter than the dimmest
    // lit points (the network has structure, not a flat glow).
    expect(min).toBe(0);
    expect(max).toBeGreaterThan(0.1);
  });

  it("changes over time (the crawling light moves)", () => {
    // Sample a fixed point in the visible field and confirm its intensity
    // differs across simulation times — the flow term animates the field.
    const r = BOARD_HALF * 1.5;
    const angle = 1.234;
    const x = r * Math.cos(angle);
    const z = r * Math.sin(angle);
    const values = new Set(
      [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0].map((t) =>
        computeVeinIntensity(x, z, BOARD_HALF, t)
      )
    );
    // The field is continuous in time, so a single point sweeps through
    // several distinct brightness levels as the light crawls.
    expect(values.size).toBeGreaterThan(1);
  });

  it("produces a different web per offset (randomised per load)", () => {
    // Sample a band of points on the visible surface at two different field
    // offsets: the lit patterns differ (the offsets land the noise lattice on
    // different cells).
    const band = Array.from({ length: 400 }, (_, i) => {
      const angle = (i / 400) * Math.PI * 2;
      const r = BOARD_HALF * 2.2;
      return [r * Math.cos(angle), r * Math.sin(angle)] as const;
    });
    const litAt = (offset: [number, number]): number => {
      let lit = 0;
      for (const [x, z] of band) {
        if (computeVeinIntensity(x, z, BOARD_HALF, 1.0, offset) > 0.01) lit += 1;
      }
      return lit;
    };
    // Different offsets shift the noise lattice to different cells, so the
    // two webs light up different parts of the same band.
    expect(litAt([1, 1])).not.toBe(litAt([3, 7]));
  });
});
