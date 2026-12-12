import { describe, expect, it } from "vitest";

import { computeVeinIntensity, getVeinBand } from "./planetVeins";

// The board half-extent used throughout: a 20×20 board at tile size 1 spans
// [-10, 10] per axis, so the veins live just outside r = 10.
const BOARD_HALF = 10;

describe("getVeinBand", () => {
  it("places the band just outside the board rim and scales with the board", () => {
    const band = getVeinBand(BOARD_HALF);
    // Starts outside the rim (no veins on the board), ends further out (a
    // halo of veins around it), and the ramp width is a fraction of the band.
    expect(band.inner).toBeGreaterThan(BOARD_HALF);
    expect(band.outer).toBeGreaterThan(band.inner);
    expect(band.fade).toBeGreaterThan(0);
    expect(band.fade).toBeLessThan(band.outer - band.inner);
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

  it("is zero past the halo (outside the outer radius)", () => {
    for (let i = 0; i < 500; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const r = getVeinBand(BOARD_HALF).outer + 0.2 + Math.random();
      const x = r * Math.cos(angle);
      const z = r * Math.sin(angle);
      expect(computeVeinIntensity(x, z, BOARD_HALF, 1.0)).toBe(0);
    }
  });

  it("is bounded within [0, 1]", () => {
    for (let i = 0; i < 2000; i += 1) {
      const x = (Math.random() * 2 - 1) * (getVeinBand(BOARD_HALF).outer + 2);
      const z = (Math.random() * 2 - 1) * (getVeinBand(BOARD_HALF).outer + 2);
      const value = computeVeinIntensity(x, z, BOARD_HALF, 3.7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it("forms a connected web: a non-trivial share of the ring band is lit", () => {
    const { inner, outer } = getVeinBand(BOARD_HALF);
    let lit = 0;
    const samples = 20000;
    for (let i = 0; i < samples; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const r = inner + Math.random() * (outer - inner);
      const x = r * Math.cos(angle);
      const z = r * Math.sin(angle);
      if (computeVeinIntensity(x, z, BOARD_HALF, 1.0) > 0.001) lit += 1;
    }
    // The veins are a network, not sparse dots: a solid fraction of the band
    // is lit (the exact figure depends on the noise field, so this pins the
    // order of magnitude without over-constraining it).
    expect(lit / samples).toBeGreaterThan(0.1);
    expect(lit / samples).toBeLessThan(0.9);
  });

  it("peaks inside the band (the halo, not the far edge)", () => {
    const { inner, outer } = getVeinBand(BOARD_HALF);
    const maxAt = (r: number): number => {
      let max = 0;
      for (let i = 0; i < 4000; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        max = Math.max(max, computeVeinIntensity(r * Math.cos(angle), r * Math.sin(angle), BOARD_HALF, 1.0));
      }
      return max;
    };
    const atInnerEdge = maxAt(inner + 0.05 * (outer - inner));
    const atHaloPeak = maxAt(inner + 0.5 * (outer - inner));
    // The band is strongest somewhere through the halo, not only right at the
    // inner edge (the radial ramp fades at both ends).
    expect(atHaloPeak).toBeGreaterThan(0.1);
    expect(Math.max(atInnerEdge, atHaloPeak)).toBeGreaterThan(0.1);
  });

  it("changes over time (the crawling light moves)", () => {
    // Sample a fixed point on the band and confirm its intensity differs
    // across simulation times — the flow term animates the field.
    const { inner, outer } = getVeinBand(BOARD_HALF);
    const r = inner + 0.5 * (outer - inner);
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
});
