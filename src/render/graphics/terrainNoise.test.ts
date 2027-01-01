import { describe, expect, it } from "vitest";

import { CRACK_SCALE, TERRAIN_NOISE_GLSL } from "./terrainNoise";

// JS port of the GLSL field so the tests can check its numerical behavior.
const terrainHash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
};
const terrainValueNoise = (x: number, y: number) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;
  return (
    mix(
      mix(terrainHash(ix, iy), terrainHash(ix + 1, iy), ux),
      mix(terrainHash(ix, iy + 1), terrainHash(ix + 1, iy + 1), ux),
      uy
    ) - 0.5
  );
};
const octaveWeight = (footprint: number) => {
  const t = Math.min(1, Math.max(0, (footprint - 0.16) / (0.5 - 0.16)));
  return 1 - t * t * (3 - 2 * t);
};
const terrainFbm = (x: number, y: number, footprint = 0) => {
  let v = 0;
  let a = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < 3; i++) {
    v += a * octaveWeight(footprint) * terrainValueNoise(px, py);
    footprint *= 2.13;
    px = px * 2.13 + 11.7;
    py = py * 2.13 + 11.7;
    a *= 0.5;
  }
  return v;
};
// Analytic gradient, ported from terrainFbmGradient.
const terrainFbmGradient = (x: number, y: number, footprint = 0) => {
  let gx = 0;
  let gy = 0;
  let a = 0.5;
  let s = 1;
  let qx = x;
  let qy = y;
  for (let i = 0; i < 3; i++) {
    const icx = Math.floor(qx);
    const icy = Math.floor(qy);
    const fcx = qx - icx;
    const fcy = qy - icy;
    const ucx = fcx * fcx * (3 - 2 * fcx);
    const ucy = fcy * fcy * (3 - 2 * fcy);
    const dux = 6 * fcx * (1 - fcx);
    const duy = 6 * fcy * (1 - fcy);
    const c00 = terrainHash(icx, icy);
    const c10 = terrainHash(icx + 1, icy);
    const c01 = terrainHash(icx, icy + 1);
    const c11 = terrainHash(icx + 1, icy + 1);
    const weight = a * s * octaveWeight(footprint * s);
    gx += weight * dux * ((c10 - c00) * (1 - ucy) + (c11 - c01) * ucy);
    gy += weight * duy * ((c01 - c00) * (1 - ucx) + (c11 - c10) * ucx);
    qx = qx * 2.13 + 11.7;
    qy = qy * 2.13 + 11.7;
    a *= 0.5;
    s *= 2.13;
  }
  return { x: gx, y: gy };
};
// The crack field, ported from `planetCrackField`: a thresholded FBM whose
// zero-crossings are thin branching lines.
const planetCrackField = (x: number, y: number) => {
  const f = terrainFbm(x, y);
  const line = Math.min(1, Math.max(0, 1 - Math.abs(f) * 64));
  return line * line;
};

describe("terrain noise field", () => {
  it("keeps the FBM grain bounded in [-1, 1] (the color and roughness mixes rely on it)", () => {
    let maxAbs = 0;
    for (let x = -20; x <= 20; x += 0.5) {
      for (let y = -20; y <= 20; y += 0.5) {
        maxAbs = Math.max(maxAbs, Math.abs(terrainFbm(x * 2.2, y * 2.2)));
      }
    }
    expect(maxAbs).toBeLessThanOrEqual(1.0 + 1e-6);
  });

  it.each([0, 0.06, 0.14, 0.3])(
    "matches finite differences at footprint %f",
    (footprint) => {
      const eps = 1e-3;
      let maxErr = 0;
      // Sample away from value-noise cell boundaries (derivative jumps there).
      for (const [x, y] of [
        [0.31, 0.47],
        [1.72, 0.83],
        [3.19, 2.44],
        [5.55, 1.02],
        [2.4, 4.9],
        [-1.23, 0.66],
      ]) {
        const numeric = {
          x:
            (terrainFbm(x + eps, y, footprint) -
              terrainFbm(x - eps, y, footprint)) /
            (2 * eps),
          y:
            (terrainFbm(x, y + eps, footprint) -
              terrainFbm(x, y - eps, footprint)) /
            (2 * eps),
        };
        const analytic = terrainFbmGradient(x, y, footprint);
        maxErr = Math.max(
          maxErr,
          Math.abs(analytic.x - numeric.x),
          Math.abs(analytic.y - numeric.y)
        );
      }
      expect(maxErr).toBeLessThan(0.02);
    }
  );

  it("fades the finest octaves first and removes subpixel relief with the color", () => {
    expect(octaveWeight(0.16)).toBe(1);
    expect(octaveWeight(0.33)).toBeCloseTo(0.5);
    expect(octaveWeight(0.5)).toBe(0);
    expect(terrainFbm(0.3, 0.9, 0.5)).toBe(0);
    expect(terrainFbmGradient(0.3, 0.9, 0.5)).toEqual({ x: 0, y: 0 });
    expect(terrainFbm(0.3, 0.9, 0.3)).toBeCloseTo(
      0.5 * octaveWeight(0.3) * terrainValueNoise(0.3, 0.9)
    );
    expect(TERRAIN_NOISE_GLSL).toContain(
      "smoothstep( 0.16, 0.5, footprint * frequency )"
    );
    expect(TERRAIN_NOISE_GLSL).toContain(
      "amplitude * fade * vec3( 1.0, frequency, frequency )"
    );
  });

  it("limits exposed mineral highlights to a minority of the board", () => {
    let count = 0;
    let exposed = 0;
    for (let x = -10; x <= 10; x += 0.125) {
      for (let z = -10; z <= 10; z += 0.125) {
        const bed = terrainFbm(
          0.107 * x + 0.062 * z + 4.7,
          -0.24 * x + 0.42 * z + 9.1
        );
        const fault = terrainFbm(
          0.79 * x + 0.53 * z + 1.2,
          -1.38 * x + 2.3 * z + 3.7
        );
        const grain = terrainFbm(x * 6, z * 6);
        const grit = terrainValueNoise(x * 25, z * 25);
        const deposit = bed + fault * 0.25 + grain * 0.13 + grit * 0.045;
        const split = fault + grain * 0.5 + grit * 0.18;
        if (deposit > 0.016 && split > 0.2) exposed++;
        count++;
      }
    }
    expect(exposed / count).toBeGreaterThan(0.02);
    expect(exposed / count).toBeLessThan(0.25);
  });

  it("is the exact string the materials inline (hash, value noise, FBM, gradient)", () => {
    // The materials splice this constant into their shaders.
    expect(TERRAIN_NOISE_GLSL).toContain("float terrainHash( vec2 p )");
    expect(TERRAIN_NOISE_GLSL).toContain("vec3 terrainSample( vec2 p )");
    expect(TERRAIN_NOISE_GLSL).toContain("float terrainFbm( vec2 p )");
    expect(TERRAIN_NOISE_GLSL).toContain(
      "vec3 terrainFbmGradient( vec2 p, float footprint )"
    );
    expect(TERRAIN_NOISE_GLSL).toContain(
      "float planetCrackField( vec2 p, float footprint, float softness )"
    );
    expect(TERRAIN_NOISE_GLSL).toContain("p = p * 2.13 + 11.7;");
    expect(TERRAIN_NOISE_GLSL).toContain("43758.5453123");
    expect(TERRAIN_NOISE_GLSL).toContain(`terrainFbm( p * ${CRACK_SCALE} )`);
    expect(TERRAIN_NOISE_GLSL).toContain(
      "smoothstep( 0.0, softness, line * line ) / spread"
    );
  });

  it("keeps the crack lines thin and sparse (branching cuts, not a wash)", () => {
    // The crack field must read as thin lines, not a broad dark wash.
    let count = 0;
    let lit = 0;
    let maxVal = 0;
    for (let x = -20; x <= 20; x += 0.25) {
      for (let y = -20; y <= 20; y += 0.25) {
        const v = planetCrackField(x * CRACK_SCALE, y * CRACK_SCALE);
        maxVal = Math.max(maxVal, v);
        if (v > 0.02) lit += 1;
        count += 1;
      }
    }
    expect(maxVal).toBeGreaterThan(0.9);
    // A thin minority of the surface carries a crack.
    expect(lit / count).toBeGreaterThan(0.02);
    expect(lit / count).toBeLessThan(0.2);
  });
});
