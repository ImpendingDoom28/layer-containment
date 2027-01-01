import { Color, DoubleSide, ShaderMaterial } from "three";

import { transparentEffectProps } from "./emissiveMaterial";
import type { BurstKind } from "./burstSilhouettes";

const CORE_DAMAGE_COLOR = "#ff303a";

export const BURST_PROFILES = {
  spawn: { shape: 0, still: 0.46 },
  death: { shape: 1, still: 0.19 },
  sale: { shape: 2, still: 0.34 },
  end: { shape: 3, still: 0.23 },
} satisfies Record<BurstKind, { shape: number; still: number }>;

const vertexShader = /* glsl */ `
  attribute vec3 anchor;
  attribute vec2 part;
  uniform float uProgress;
  uniform float uShape;
  uniform float uStatic;
  uniform float uVariation;
  uniform float uSpawnScale;
  uniform float uSpawnCenter;
  varying vec2 vUv;
  varying vec2 vPart;
  varying float vPhase;

  void main() {
    float p = clamp(uProgress - 0.12 * part.y, 0.0, 1.0);
    vec3 q = position;
    if (uShape < 0.5) {
      if (part.x > 3.5) {
        float expansion = smoothstep(0.0, 0.48, p);
        float travel = smoothstep(0.0, 0.88, p);
        float drag = 0.85 * sin(3.141593 * travel) * (1.0 - uStatic);
        float roll = (uVariation - 0.5) * 0.48 + 0.32 * travel;
        float c = cos(roll);
        float s = sin(roll);
        q.yz = mat2(c, s, -s, c) * q.yz * mix(0.76, 1.10, expansion);
        q.x += min(q.x, 0.0) * drag + mix(-0.03, 0.23, travel);
        q.y += uSpawnCenter * expansion;
      } else {
        q.y /= uSpawnScale;
      }
    } else if (uShape < 1.5) {
      float kick = 1.0 - pow(1.0 - p, 4.0);
      q = anchor + (q - anchor) * mix(0.72, 1.48, kick);
      if (part.x > 2.5) {
        q.y += 0.18 * kick - 0.34 * p * p;
        q.xz *= 0.9 + 0.18 * uVariation;
      }
      q *= 0.64;
    } else if (uShape < 2.5) {
      float retract = smoothstep(0.08, 0.64, p);
      if (part.x < 2.5) {
        q = anchor * (1.0 - 0.87 * retract) + (q - anchor) * (1.0 - 0.74 * retract);
        q.y += retract * (0.2 + 1.2 * length(position.xz - anchor.xz));
      } else {
        q.y *= mix(0.18, 1.0, smoothstep(0.26, 0.73, p));
      }
    } else {
      float shear = 1.0 - pow(1.0 - p, 3.0);
      q.xz += anchor.xz * (0.55 * shear);
      q.y += 0.2 * shear - 0.52 * p * p;
    }
    vUv = uv;
    vPart = part;
    vPhase = p;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTint;
  uniform float uShape;
  uniform float uDetail;
  uniform float uStatic;
  varying vec2 vUv;
  varying vec2 vPart;
  varying float vPhase;

  float fall(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }

  float gridLine(float axis, float width) {
    float distanceToLine = abs(fract(axis + 0.5) - 0.5);
    float aa = clamp(0.7 * fwidth(axis), 0.01, 0.15);
    return fall(max(0.0, width - aa), width + aa, distanceToLine);
  }

  void main() {
    float p = vPhase;
    float u = vUv.x;
    float v = vUv.y;
    float across = abs(u * 2.0 - 1.0);
    float style = vPart.x;
    float endFade = fall(0.48, 0.99, p);
    float a = 0.0;
    float hot = 0.0;
    vec3 rgb = uTint;

    if (style < 0.5) {
      float ribbon = fall(0.12, 1.0, across);
      float tips = smoothstep(0.0, 0.18, v) * fall(0.68, 1.0, v);
      a = ribbon * tips * fall(0.34, 0.68, p) * 0.63;
      hot = fall(0.09, 0.47, across) * 0.47;
    } else if (style < 1.5) {
      vec2 edge = min(vUv, 1.0 - vUv);
      float chamfer = smoothstep(0.075, 0.14, edge.x + edge.y);
      float border = fall(0.041, 0.086, min(edge.x, edge.y));
      if (uShape > 2.5) {
        float zigzag = abs(fract(v * 2.9 + vPart.y) * 2.0 - 1.0);
        float bend = mix(0.28, 0.62, v) + 0.16 * zigzag;
        float fracture = fall(0.01, 0.037, abs(u - bend))
          * smoothstep(0.07, 0.14, min(edge.x, edge.y));
        float scan = 0.86 + 0.14 * sin(v * 47.0);
        a = chamfer * (0.16 + 0.52 * border + 0.61 * fracture) * scan * fall(0.17, 0.85, p);
        hot = 0.28 * border + 0.65 * fracture;
      } else {
        float bevel = 0.72 * border + 0.25 * fall(0.018, 0.042, abs(v - 0.22));
        rgb = mix(vec3(0.067, 0.095, 0.114), rgb, 0.35 + 0.51 * bevel);
        a = chamfer * (0.48 + 0.47 * bevel) * fall(0.40, 0.80, p);
        hot = 0.30 * bevel;
      }
    } else if (style < 2.5) {
      vec2 q = vUv * 2.0 - 1.0;
      float noise = sin(q.x * 19.0 + q.y * 8.0 - p * 3.0) * sin(q.y * 14.0 - q.x * 5.0);
      float r = length(q) + noise * 0.09;
      a = fall(0.00, 0.93, r) * (0.75 + noise * 0.25);
      if (uShape > 0.5) {
        a *= 0.36 * smoothstep(0.0, 0.21, p) * endFade;
        rgb = mix(vec3(0.24, 0.21, 0.17), rgb, 0.18 * fall(0.08, 0.45, p));
      } else {
        a *= 0.28 * fall(0.28, 0.83, p);
        hot = 0.13;
      }
      if (uDetail > 0.5) a *= 0.64;
      if (uDetail > 1.5 || uStatic > 0.5) a *= 0.52;
    } else if (style > 3.5) {
      float ribs = uDetail > 1.5 ? 6.0 : (uDetail > 0.5 ? 12.0 : 14.0);
      float rings = uDetail > 1.5 ? 4.0 : (uDetail > 0.5 ? 6.0 : 8.0);
      float width = uDetail > 1.5 ? 0.052 : 0.032;
      float grid = max(gridLine(u * ribs, width), gridLine(v * rings, width));
      float center = mix(-0.08, 1.08, smoothstep(0.0, 1.0, p));
      float pulseWidth = mix(0.20, 0.27, uStatic);
      float pulse = fall(0.06, pulseWidth, abs(v - center));
      float envelope = smoothstep(0.0, 0.12, p) * fall(0.77, 1.0, p);
      float side = gl_FrontFacing ? 1.0 : 0.18;
      a = grid * pulse * envelope * side;
      hot = 0.21 + 0.21 * pulse;
    } else if (uShape < 1.5) {
      a = (0.65 + 0.35 * fall(0.28, 0.93, v)) * fall(0.06, 0.55, p);
      hot = fall(0.2, 0.95, v) * (0.59 + 0.34 * fall(0.02, 0.34, p));
    } else {
      float signal = smoothstep(0.24, 0.52, p) * fall(0.68, 0.96, p);
      if (uStatic > 0.5) signal = 0.74;
      a = fall(0.07, 0.96, across) * fall(0.46, 1.0, v) * signal * 0.59;
      hot = fall(0.06, 0.61, across) * 0.56;
    }
    if (uStatic > 0.5) a *= 0.77;
    if (a < 0.006) discard;
    float white = uShape > 2.5 ? 0.0 : hot * 0.30;
    gl_FragColor = vec4(rgb * (1.05 + 1.5 * hot) + vec3(white), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const createBurstMaterial = (
  kind: BurstKind,
  color: string,
  spawnScale = 1,
  spawnCenter = 0
) => {
  const uniforms = {
    uTint: { value: new Color(kind === "end" ? CORE_DAMAGE_COLOR : color) },
    uProgress: { value: BURST_PROFILES[kind].still },
    uShape: { value: BURST_PROFILES[kind].shape },
    uDetail: { value: 0 },
    uStatic: { value: 1 },
    uVariation: { value: 0 },
    uSpawnScale: { value: spawnScale },
    uSpawnCenter: { value: spawnCenter / spawnScale },
  };
  const material = new ShaderMaterial({
    ...transparentEffectProps(1),
    uniforms,
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    forceSinglePass: true,
  });
  return { material, uniforms };
};
