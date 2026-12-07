import { useFrame } from "@react-three/fiber";
import { FC, memo, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  Color,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  Vector3,
  Box3,
  BufferGeometry,
  type Group,
  type Mesh,
  type Points,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import {
  getBillboardLocalQuaternion,
} from "../../../utils/planetSurfaceMapping";
import {
  enemyUpgradesSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import type {
  EnemyUpgradeId,
  EnemyUpgradeStack,
} from "../../../core/types/game";

import {
  GLOW_SHELL_GEOMETRY,
  REGEN_RING_GEOMETRY,
  SHIELD_PLATE_GEOMETRY,
  STRAP_PLANE_GEOMETRY,
} from "./primitives/UpgradeVisualGeometries";

type UpgradeEffectProps = {
  enemySize: number;
  upgradeStacks: EnemyUpgradeStack[];
};

const FALLBACK_COLOR = "#ffffff";
// The regen ring is a crisp ground stripe hugging the body's base (unit radius
// 1, see REGEN_RING_GEOMETRY). The tier scale keeps it clear of the body and
// grows it slightly each tier; the same value anchors the particle stream.
const REGEN_RING_SCALE_BASE = 1.04;
const REGEN_RING_SCALE_STEP = 0.05;
// The rising glow points: more per tier (readable tier difference), faster
// than before so the stream doesn't sit on the enemy.
const REGEN_PARTICLE_BASE = 4;
const REGEN_PARTICLE_STEP = 2;
const REGEN_POINT_SIZE = 0.22;
const REGEN_POINT_SIZE_GROWTH = 1.0;

// The ground ring uses the same crisp basic material as the selected tower's
// range circle (unlit, fully opaque-ish, double-sided) — the "same ring on the
// bottom as the range circle" look — only tinted with the upgrade color.
// Cached per color; never disposed (app-lifetime, tiny).
const regenRingMaterialCache = new Map<string, MeshBasicMaterial>();
const getRegenRingMaterial = (color: string): MeshBasicMaterial => {
  const entry = regenRingMaterialCache.get(color);
  if (entry) return entry;
  const material = new MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    side: DoubleSide,
    depthWrite: false,
  });
  regenRingMaterialCache.set(color, material);
  return material;
};

/**
 * White-to-transparent fade along the strap length (u=0 is the tail, u=1 the
 * head), so the ribbon melts out behind the enemy. Built once in the browser;
 * in node (RTTR) `document` is absent and the map is simply omitted.
 */
const createStrapFadeTexture = (): CanvasTexture | null => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 8;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createLinearGradient(0, 0, 64, 0);
  // u=0 is the far tail, u=1 the head (inside the body). Solid from just
  // behind the body out to a soft point at the far tail, so the ribbon reads
  // clearly from the top-down camera.
  gradient.addColorStop(0, "rgba(255,255,255,0)");
  gradient.addColorStop(0.35, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,1)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 8);
  return new CanvasTexture(canvas);
};

const STRAP_FADE_TEXTURE = createStrapFadeTexture();

// One material per (color, opacity, intensity): every enemy sharing an
// upgrade picks the same compiled program; per-enemy animation lives on the
// meshes (scale/position/quaternion), never on the shared material. The
// missing-out veil is the exception: it is a custom-shaded quad whose wisp
// bands, drift, sway and opacity all run per frame, so it animates through its
// own shader uniforms.
const materialCache = new Map<string, MeshStandardMaterial>();

// The missing-out "ghost veil": a soft ethereal sheet lying just behind the
// body (billboarded, always facing the camera), like the spectral form the
// enemy is half-materialized from. One shared quad, one shader program;
// per-color materials carry the wisp texture (a canvas-baked noise field) and
// the tint. The animation is time-based (uTime) so every enemy drifts, sways
// and shimmers on its own phase, while tier rides in a static per-enemy
// uniform (uTier) that widens and brightens the veil.
// Rest footprint of the veil in body-radius (`enemySize`) units. The body's
// visible height is its diameter (2 radii, feet at y = 0 to head at y = 2),
// and the body occludes the sheet's center, so the visible part of the veil is
// the soft halo around the silhouette. The sheet is only a little larger than
// the body and centered near the body's midpoint, so the halo hugs the enemy
// evenly (it peeks a touch around the edges and above the head, and dissolves
// into the ground below the feet) instead of standing up as a separate flame.
// Per-frame scale adds the tier width and the breathing swell.
const GHOST_VEIL_WIDTH = 3.0;
const GHOST_VEIL_HEIGHT = 3.0;
const GHOST_VEIL_OPACITY_BASE = 0.1;
const GHOST_VEIL_OPACITY_STEP = 0.04;
const GHOST_VEIL_TIER_STEP = 0.06;
const GHOST_VEIL_BREATH = 0.05;
// The group sits a touch below the body's midpoint so the top of the halo
// barely rises above the head while the bottom dissolves into the ground.
const GHOST_VEIL_CENTER_Y = 0.85;
// The quad is a PlaneGeometry scaled to the rest footprint (per-frame scale
// adds the tier width and the breathing swell); the mesh is pushed back along
// local -z (the billboarded group faces the camera, so -z is away from it —
// behind the enemy). Double-sided, so the mirroring of the plane's normal
// never matters.
const GHOST_VEIL_GEOMETRY: PlaneGeometry = new PlaneGeometry(1, 1);
GHOST_VEIL_GEOMETRY.scale(GHOST_VEIL_WIDTH, GHOST_VEIL_HEIGHT, 1);

// A soft cloudy-noise field (two value-noise octaves) with an elliptical
// vignette and a downward fade, so the wisps read as a wavy spectral sheet
// that is densest at the core and dissolves toward the edges and the ground.
// The noise is sampled on a torus (wrapped), so the texture tiles seamlessly
// when the shader scrolls it. Built once in the browser; in node (RTTR)
// `document` is absent and the map is omitted — the shader still runs there on
// a clear texture.
let ghostVeilTexture: CanvasTexture | null = null;
const getGhostVeilTexture = (): CanvasTexture | null => {
  if (ghostVeilTexture) return ghostVeilTexture;
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const smoothstep = (t: number): number => t * t * (3 - 2 * t);
  // One torus-wrapped value-noise lattice per octave; the corner wrap keeps
  // the field periodic, so the scrolled texture never shows a seam.
  const octaves = [4, 8].map((cells) => {
    const lattice: number[] = [];
    for (let i = 0; i < cells * cells; i += 1) lattice.push(Math.random());
    const at = (x: number, y: number): number =>
      lattice[
        ((((x + 1) % cells) + cells) % cells) * cells +
          ((((y + 1) % cells) + cells) % cells)
      ];
    return (x: number, y: number): number => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const tx = smoothstep(x - xi);
      const ty = smoothstep(y - yi);
      const a = at(xi, yi);
      const b = at(xi + 1, yi);
      const c = at(xi, yi + 1);
      const d = at(xi + 1, yi + 1);
      return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    };
  });
  // The body (radius = enemySize) occludes the sheet's center, so the visible
  // part of the veil is the soft halo around the silhouette. The falloff is a
  // broad, dim elliptical radial (densest at the core, fading gently to the
  // edges) rather than a bright ring: it reads as a gentle mist the enemy
  // lies inside, not a hot outline or a flame. `aspect` matches the sheet's
  // width/height so the fade reaches the edges at the same rate along every
  // direction.
  const aspect = GHOST_VEIL_WIDTH / GHOST_VEIL_HEIGHT;
  const imageData = context.createImageData(size, size);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = px / (size - 1);
      // PlaneGeometry UV: v=1 is the top of the sheet, v=0 the bottom. The
      // canvas is flipped on upload (CanvasTexture flipY), so the canvas's
      // top row (py=0) samples at v=1 — the mapping is v = (size-1-py)/(size-1).
      const v = (size - 1 - py) / (size - 1);
      const noise =
        octaves[0](u * 4, v * 4) * 0.65 + octaves[1](u * 8, v * 8) * 0.35;
      // Broad elliptical radial falloff, soft all the way to the edges so no
      // hard rectangle is ever visible.
      const dx = (u - 0.5) * aspect;
      const dy = v - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy);
      const fall = Math.max(0, 1 - r / 0.72);
      const vignette = fall * fall * (3 - 2 * fall);
      // A soft, even falloff: the halo stays gentle at the top (it must not
      // flare above the head) and dissolves into the ground toward the bottom.
      const vertical = 0.55 + 0.45 * v;
      const brightness = Math.max(
        0,
        Math.min(1, (noise * 1.3 - 0.15) * vignette * vertical)
      );
      // White in rgb, the shape in alpha: the shader tints with uColor and
      // reads the silhouette (vignette + fade) from the alpha channel.
      const index = (py * size + px) * 4;
      imageData.data[index] = 255;
      imageData.data[index + 1] = 255;
      imageData.data[index + 2] = 255;
      imageData.data[index + 3] = 255 * brightness;
    }
  }
  context.putImageData(imageData, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  ghostVeilTexture = texture;
  return texture;
};

// The veil's fragment program: one soft wisp field, sampled at a gently
// drifting (and slightly swaying) position, so the sheet breathes and moves
// without ever reading as a static decal or a hot spot. The texture's own
// alpha carries the halo falloff (brightest hugging the body, fading outward),
// so the alpha is kept linear in the field — no hot spots, just a smooth
// ethereal mist. uOpacity scales the overall strength (it breathes per frame)
// and the color gently brightens with the field and the tier.
const GHOST_VEIL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GHOST_VEIL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uTier;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    // One soft field, drifting slowly and swaying with a gentle lateral wave
    // (the noise tiles seamlessly, so the scroll never shows a seam).
    vec2 uv = vUv + vec2(0.02, -0.015) * uTime;
    uv.x += sin(vUv.y * 3.0 + uTime * 0.5) * 0.01;
    float field = texture2D(uMap, uv).a;
    // A very slight shimmer keeps the mist alive without flicker.
    float shimmer = 0.92 + 0.08 * sin(uTime * 1.2 + vUv.x * 3.0);
    float alpha = field * uOpacity * shimmer;
    if (alpha < 0.003) discard;
    // The color brightens a little where the field is dense and with tier.
    float glow = 0.85 + 0.3 * field * (0.6 + 0.4 * uTier);
    gl_FragColor = vec4(uColor * glow, alpha);
  }
`;
// One material per (tint, tier): every missing-out enemy of the same color
// and tier shares the program, the wisp texture, and the animation uniforms.
// The animation runs on a single shared clock (uTime), but uTier and uOpacity
// are written per frame and differ by tier — a per-color cache would hand
// every tier the same material and the last frame's write would win for all
// of them, so each tier gets its own instance (a handful at most). The node
// (RTTR) never compiles the shader.
const ghostVeilMaterialCache = new Map<string, ShaderMaterial>();
const getGhostVeilMaterial = (color: string, tier: number): ShaderMaterial => {
  const key = `ghostVeil|${color}|${tier}`;
  const entry = ghostVeilMaterialCache.get(key);
  if (entry) return entry;
  const material = new ShaderMaterial({
    vertexShader: GHOST_VEIL_VERTEX_SHADER,
    fragmentShader: GHOST_VEIL_FRAGMENT_SHADER,
    uniforms: {
      uMap: { value: getGhostVeilTexture() },
      uColor: { value: new Color(color) },
      uTime: { value: 0 },
      uTier: { value: tier },
      uOpacity: { value: GHOST_VEIL_OPACITY_BASE },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  ghostVeilMaterialCache.set(key, material);
  return material;
};
const getEmissiveMaterial = (
  color: string,
  opacity: number,
  emissiveIntensity: number
): MeshStandardMaterial => {
  const key = `${color}|${opacity}|${emissiveIntensity}`;
  let material = materialCache.get(key);
  if (!material) {
    material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    materialCache.set(key, material);
  }
  return material;
};

// All swift straps are white, so a single shared additive material. The fade
// map is omitted in node (no canvas) where the straps render solid.
const STRAP_MATERIAL = new MeshBasicMaterial({
  color: "#ffffff",
  transparent: true,
  opacity: 0.4,
  blending: AdditiveBlending,
  depthWrite: false,
  side: DoubleSide,
});
if (STRAP_FADE_TEXTURE) STRAP_MATERIAL.map = STRAP_FADE_TEXTURE;

// One soft radial-gradient sprite shared by every regen glow point (a canvas
// glow: white core fading to transparent). Lazily created so importing this
// module in a DOM-less (node) test environment never touches `document`.
let regenGlowTexture: CanvasTexture | null = null;
const getRegenGlowTexture = (): CanvasTexture | null => {
  if (regenGlowTexture) return regenGlowTexture;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.65)");
  gradient.addColorStop(0.7, "rgba(255,255,255,0.2)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  regenGlowTexture = new CanvasTexture(canvas);
  return regenGlowTexture;
};

// A single soft glow point instead of a faceted sphere: the previous small
// SphereGeometry particles read as hard, chunky dots (low-poly shading + a
// hard alpha edge), so each is now a billboarding point sprite — a radial
// gradient that is soft-edged, round, and camera-facing, and blends additively
// so overlapping points merge into a continuous stream instead of separate
// spheres. One `Points` object per enemy (one draw call) replaces the per-
// particle meshes; positions and per-point progress are written to the buffer
// in `useFrame`. The point size follows three's size-attenuation convention
// (`size * halfViewportHeight / -mvPosition.z`), so the points shrink with
// distance exactly like the rest of the scene.
const REGEN_POINT_VERTEX_SHADER = /* glsl */ `
  attribute float aProgress;
  uniform float uSize;
  uniform float uScale;
  uniform float uGrowth;
  varying float vProgress;
  void main() {
    vProgress = aProgress;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * (1.0 + uGrowth * aProgress) * uScale / max(-mvPosition.z, 1e-4);
    gl_Position = projectionMatrix * mvPosition;
  }
`;
const REGEN_POINT_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vProgress;
  void main() {
    // The glow texture is always present in the browser (a canvas 2d context
    // always exists there); node (RTTR) never compiles this shader, so no
    // null guard is possible or needed — GLSL can't compare a sampler2D
    // against null anyway.
    // Fade in on spawn and out on the way up (sine, the old behaviour) so the
    // stream reads as a continuous plume rather than a popping line.
    float alpha = 0.85 * sin(vProgress * 3.14159265359);
    gl_FragColor = vec4(uColor, alpha);
    gl_FragColor *= texture2D(uMap, gl_PointCoord);
  }
`;
// One Points material per color (the stream is tinted by the upgrade's
// indicator color); every enemy of that color shares the program. Never
// disposed (app-lifetime, tiny).
const regenPointMaterialCache = new Map<string, ShaderMaterial>();
const getRegenPointMaterial = (color: string): ShaderMaterial => {
  const entry = regenPointMaterialCache.get(color);
  if (entry) return entry;
  const material = new ShaderMaterial({
    vertexShader: REGEN_POINT_VERTEX_SHADER,
    fragmentShader: REGEN_POINT_FRAGMENT_SHADER,
    uniforms: {
      uSize: { value: REGEN_POINT_SIZE },
      uScale: { value: 1 },
      uGrowth: { value: REGEN_POINT_SIZE_GROWTH },
      uColor: { value: new Color(color) },
      uMap: { value: getRegenGlowTexture() },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
  });
  regenPointMaterialCache.set(color, material);
  return material;
};
// The stream buffer is sized for the max tier; the visible count is set per
// enemy via drawRange. The attributes are mutated every frame, so each enemy
// owns its own geometry — a shared one would let the last-updated enemy
// clobber every other regenerating enemy's stream. The texture and materials
// stay shared; the per-enemy geometry is disposed on unmount (same pattern as
// the shield/strap merged geometries).
const REGEN_POINT_MAX = REGEN_PARTICLE_BASE + 2 * REGEN_PARTICLE_STEP;
const createRegenPointGeometry = (): BufferGeometry => {
  const positions = new Float32Array(REGEN_POINT_MAX * 3);
  const progress = new Float32Array(REGEN_POINT_MAX);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("aProgress", new BufferAttribute(progress, 1));
  // Static, conservative bounds covering the largest enemy's stream (x/z
  // ~0.7, y up to ~0.8). The points are `frustumCulled={false}`, so three
  // never tests them directly; these bounds only feed the enemy group's own
  // frustum-culling radius (which reads `geometry.boundingBox` for Points) so
  // a rising stream never outgrows the culling sphere at the view boundary.
  const bounds = new Box3();
  bounds.min.set(-0.75, 0, -0.75);
  bounds.max.set(0.75, 0.85, 0.75);
  geometry.boundingBox = bounds;
  return geometry;
};

// The regen ring's animated wave: the same traveling-swelling band the
// selected tower's range circle uses (RangeFadeWall) — one quad per segment,
// standing on the ring line and reaching up to a crest that travels around
// the ring, fading to transparent at the top. Two counter-rotating
// sine components (a slow 3-crest swell plus a faster 7-crest ripple)
// sharpened to crest-like peaks, exactly as in RangeFadeWall. Built at unit
// radius and scaled per enemy; the per-enemy geometry is mutated in
// `useFrame` and disposed on unmount (same ownership rule as the point
// stream buffer).
const REGEN_WAVE_SEGMENTS = 96;
const REGEN_WAVE_DELTA = (Math.PI * 2) / REGEN_WAVE_SEGMENTS;
// The regen ring is small (hugging the body), so the swell is scaled down to
// a gentle crest (~a fifth of the ring radius) — the same traveling-swelling
// character as the range wall, which crests at ~19% of its (much larger)
// range, rather than a tall plume on a tiny ring. The range wall's crest is a
// fixed 0.75 world units, but the ring's geometry is unit-radius and scaled
// per enemy, so this multiplier keeps the crest proportional to the ring.
const REGEN_WAVE_HEIGHT = 0.25;
const REGEN_WAVE_BASE = 0.12;
const REGEN_WAVE_A1 = 0.45;
const REGEN_WAVE_K1 = 3;
const REGEN_WAVE_S1 = 1.2;
const REGEN_WAVE_A2 = 0.18;
const REGEN_WAVE_K2 = 7;
const REGEN_WAVE_S2 = 2.1;

// The traveling swell: the sum of two counter-rotating sine components
// (a slow 3-crest swell plus a faster 7-crest ripple), sharpened to
// crest-like peaks (the same formula as RangeFadeWall's waveHeight).
const regenWaveCrest = (theta: number, t: number): number => {
  const s1 = 0.5 + 0.5 * Math.sin(theta * REGEN_WAVE_K1 - t * REGEN_WAVE_S1);
  const s2 = 0.5 + 0.5 * Math.sin(theta * REGEN_WAVE_K2 + t * REGEN_WAVE_S2);
  return (
    (REGEN_WAVE_BASE +
      REGEN_WAVE_A1 * s1 * s1 * s1 +
      REGEN_WAVE_A2 * s2 * s2 * s2) *
    REGEN_WAVE_HEIGHT
  );
};

const createRegenWaveGeometry = (): BufferGeometry => {
  const delta = (Math.PI * 2) / REGEN_WAVE_SEGMENTS;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < REGEN_WAVE_SEGMENTS; i += 1) {
    const thetaA = i * delta;
    const thetaB = (i + 1) * delta;
    const hA = regenWaveCrest(thetaA, 0);
    const hB = regenWaveCrest(thetaB, 0);
    // 0: base/left, 1: base/right, 2: top/right, 3: top/left.
    positions.push(
      Math.cos(thetaA),
      0,
      Math.sin(thetaA),
      Math.cos(thetaB),
      0,
      Math.sin(thetaB),
      Math.cos(thetaB),
      hB,
      Math.sin(thetaB),
      Math.cos(thetaA),
      hA,
      Math.sin(thetaA)
    );
    // Per-vertex alpha: a solid base at the ring line fading to 0 at the
    // crest (white is carried by the shared additive material's color).
    colors.push(1, 1, 1, 0.45, 1, 1, 1, 0.45, 1, 1, 1, 0, 1, 1, 1, 0);
    const base = i * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
};

// All regen waves share the indicator color, so one material per color
// (tinted additive, vertex alpha carries the crest fade); never disposed
// (app-lifetime, tiny).
const regenWaveMaterialCache = new Map<string, MeshBasicMaterial>();
const getRegenWaveMaterial = (color: string): MeshBasicMaterial => {
  const entry = regenWaveMaterialCache.get(color);
  if (entry) return entry;
  const material = new MeshBasicMaterial({
    color,
    vertexColors: true,
    transparent: true,
    blending: AdditiveBlending,
    side: DoubleSide,
    depthWrite: false,
  });
  regenWaveMaterialCache.set(color, material);
  return material;
};

const _mergeM = new Matrix4();
const _mergeQ = new Quaternion();
const _mergeS = new Vector3(1, 1, 1);
const _mergeP = new Vector3();
const _mergeE = new Euler();

// Bake a per-part transform into a copy of a shared geometry and merge the
// parts into one static geometry (the Bridge pattern): the shared sources are
// only read, the temp copies are disposed after the merge, and the merged
// geometry is the caller's to dispose on rebuild/unmount.
const mergeBaked = (
  parts: {
    geometry: BufferGeometry;
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
  }[]
): BufferGeometry => {
  const baked = parts.map(({ geometry, position, rotation, scale }) =>
    geometry
      .clone()
      .applyMatrix4(
        _mergeM.compose(
          _mergeP.set(position[0], position[1], position[2]),
          _mergeQ.setFromEuler(
            _mergeE.set(rotation[0], rotation[1], rotation[2])
          ),
          _mergeS.set(scale[0], scale[1], scale[2])
        )
      )
  );
  const merged = mergeGeometries(baked);
  baked.forEach((part) => part.dispose());
  return merged;
};

type EffectLayout = {
  hasShield: boolean;
  shieldTier: number;
  shieldColor: string;
  hasGlow: boolean;
  glowScale: number;
  glowOpacity: number;
  glowColor: string;
  hasRegen: boolean;
  regenTier: number;
  regenParticleCount: number;
  regenColor: string;
  hasSwift: boolean;
  swiftTier: number;
  hasMissingOut: boolean;
  missingOutTier: number;
  missingOutColor: string;
};

const buildEffectLayout = (
  upgradeStacks: EnemyUpgradeStack[],
  upgradeConfigs:
    Record<EnemyUpgradeId, { indicatorColor: string }> | null | undefined
): EffectLayout => {
  const colorOf = (id: EnemyUpgradeId) =>
    upgradeConfigs?.[id]?.indicatorColor ?? FALLBACK_COLOR;
  const layout: EffectLayout = {
    hasShield: false,
    shieldTier: 0,
    shieldColor: FALLBACK_COLOR,
    hasGlow: false,
    glowScale: 1,
    glowOpacity: 0,
    glowColor: FALLBACK_COLOR,
    hasRegen: false,
    regenTier: 0,
    regenParticleCount: 0,
    regenColor: FALLBACK_COLOR,
    hasSwift: false,
    swiftTier: 0,
    hasMissingOut: false,
    missingOutTier: 0,
    missingOutColor: FALLBACK_COLOR,
  };
  for (const stack of upgradeStacks) {
    switch (stack.id) {
      case "armored":
        layout.hasShield = true;
        layout.shieldTier = stack.tier;
        layout.shieldColor = colorOf(stack.id);
        break;
      case "slowResistance":
        layout.hasGlow = true;
        layout.glowScale = 1.16 + (stack.tier - 1) * 0.06;
        layout.glowOpacity = 0.12 + stack.tier * 0.03;
        layout.glowColor = colorOf(stack.id);
        break;
      case "regenerating":
        layout.hasRegen = true;
        layout.regenTier = stack.tier;
        layout.regenParticleCount =
          REGEN_PARTICLE_BASE + (stack.tier - 1) * REGEN_PARTICLE_STEP;
        layout.regenColor = colorOf(stack.id);
        break;
      case "swift":
        layout.hasSwift = true;
        layout.swiftTier = stack.tier;
        break;
      case "missingOut":
        layout.hasMissingOut = true;
        layout.missingOutTier = stack.tier;
        layout.missingOutColor = colorOf(stack.id);
        break;
      default:
        break;
    }
  }
  return layout;
};

/**
 * Physical upgrade visuals anchored to the enemy (no floating icons):
 *
 * - Armored: small 3D shield plates standing on the ground in front of the
 *   body (1/2/3 per tier).
 * - Unstoppable: a shallow purple glow shell hugging the body; the higher the
 *   tier, the wider and brighter the halo.
 * - Regenerating: a crisp green ground ring hugging the body (the same flat
 *   strip style as the selected tower's range circle) emitting a smooth stream
 *   of green glow points that rise and fade out.
 * - Swift: white speed straps trailing behind the enemy along its travel
 *   direction (1/2/3 per tier).
 * - Missing Out: an animated ghost veil lying just behind the body — a soft,
 *   billboarded wisp sheet (the spectral form the enemy half-materializes
 *   from) that drifts, sways and shimmers while its opacity breathes, so it
 *   reads as a gentle ethereal form rather than a hard shell.
 */
export const UpgradeEffect: FC<UpgradeEffectProps> = memo(
  ({ enemySize, upgradeStacks }) => {
    const reducedMotion = useReducedMotion();
    const { getSimulationTime, getTimeScale } = useSimulationClock();
    const enemyUpgrades = useGameStore(enemyUpgradesSelector);
    const timeRef = useRef(0);
    const dirGroupRef = useRef<Group>(null);
    const glowRef = useRef<Mesh>(null);
    // The ghost veil is a billboarded group (the group faces the camera, the
    // quad inside it hangs behind the body on local -z). The per-frame
    // billboard math runs on scratch quaternions, so no per-frame allocation.
    const veilRef = useRef<Group>(null);
    const veilMeshRef = useRef<Mesh>(null);
    const veilCameraQuat = useRef(new Quaternion());
    const veilGroupQuat = useRef(new Quaternion());
    const ringRef = useRef<Mesh>(null);
    const regenWaveRef = useRef<Mesh>(null);
    const regenPointsRef = useRef<Points>(null);

    const layout = useMemo(
      () => buildEffectLayout(upgradeStacks, enemyUpgrades),
      [upgradeStacks, enemyUpgrades]
    );

    // The shield plates are static relative to the direction group (the
    // group carries the per-frame motion), so their per-plate transforms are
    // baked into one merged geometry per (tier, size) — one draw call instead
    // of one per plate. Same for the swift straps, which sit at constant
    // offsets in the group.
    const shieldGeometry = useMemo(() => {
      if (!layout.hasShield) return null;
      const tier = layout.shieldTier;
      const placements: {
        position: [number, number, number];
        scale: [number, number, number];
      }[] = [];
      if (tier === 1) {
        placements.push({
          position: [enemySize * 1.15, 0.48 * enemySize, 0],
          scale: [enemySize * 0.7, enemySize * 0.95, enemySize * 0.5],
        });
      } else if (tier === 2) {
        placements.push(
          {
            position: [enemySize * 1.1, 0.38 * enemySize, -0.45 * enemySize],
            scale: [enemySize * 0.55, enemySize * 0.75, enemySize * 0.5],
          },
          {
            position: [enemySize * 1.1, 0.38 * enemySize, 0.45 * enemySize],
            scale: [enemySize * 0.55, enemySize * 0.75, enemySize * 0.5],
          }
        );
      } else {
        placements.push(
          {
            position: [enemySize * 1.15, 0.48 * enemySize, 0],
            scale: [enemySize * 0.7, enemySize * 0.95, enemySize * 0.5],
          },
          {
            position: [enemySize * 1.05, 0.35 * enemySize, -0.64 * enemySize],
            scale: [enemySize * 0.55, enemySize * 0.7, enemySize * 0.5],
          },
          {
            position: [enemySize * 1.05, 0.35 * enemySize, 0.64 * enemySize],
            scale: [enemySize * 0.55, enemySize * 0.7, enemySize * 0.5],
          }
        );
      }
      return mergeBaked(
        placements.map((placement) => ({
          geometry: SHIELD_PLATE_GEOMETRY,
          position: placement.position,
          // Plate normal (local +z) rotated to the travel direction so the
          // shield face is perpendicular to the path.
          rotation: [0, Math.PI / 2, 0] as [number, number, number],
          scale: placement.scale,
        }))
      );
    }, [layout.hasShield, layout.shieldTier, enemySize]);

    const strapGeometry = useMemo(() => {
      if (!layout.hasSwift) return null;
      const tier = layout.swiftTier;
      return mergeBaked(
        Array.from({ length: tier }, (_, index) => ({
          geometry: STRAP_PLANE_GEOMETRY,
          // Flat ribbon just above the ground (the feet plane is y = 0),
          // trailing behind the body along the travel direction; the per-tier
          // z-spread was previously driven per frame, but the offsets are
          // constant per tier.
          position: [
            -1.0 * enemySize,
            0.04 * enemySize,
            (index - (tier - 1) / 2) * enemySize * 0.6,
          ] as [number, number, number],
          rotation: [Math.PI / 2, 0, 0] as [number, number, number],
          scale: [
            2.6 * enemySize,
            0.55 * enemySize,
            1,
          ] as [number, number, number],
        }))
      );
    }, [layout.hasSwift, layout.swiftTier, enemySize]);

    useEffect(() => {
      return () => {
        shieldGeometry?.dispose();
      };
    }, [shieldGeometry]);

    useEffect(() => {
      return () => {
        strapGeometry?.dispose();
      };
    }, [strapGeometry]);

    // Each enemy owns its regen stream buffer (positions + progress are
    // mutated per frame), so it must not be shared between enemies.
    const regenPointGeometry = useMemo(
      () => (layout.hasRegen ? createRegenPointGeometry() : null),
      [layout.hasRegen]
    );
    useEffect(() => {
      return () => {
        regenPointGeometry?.dispose();
      };
    }, [regenPointGeometry]);

    // Each enemy owns its wave band's top-vertex buffer too (mutated per
    // frame), so it must not be shared between enemies.
    const regenWaveGeometry = useMemo(
      () => (layout.hasRegen ? createRegenWaveGeometry() : null),
      [layout.hasRegen]
    );
    useEffect(() => {
      return () => {
        regenWaveGeometry?.dispose();
      };
    }, [regenWaveGeometry]);

    useFrame((state, delta) => {
      const scaledDelta = delta * getTimeScale();
      timeRef.current += scaledDelta;
      const time = timeRef.current;
      // The wave crest travels on the simulation clock (like the range wall):
      // it freezes with the world on pause, and reduced motion pins it to the
      // still t = 0 crest.
      const waveTime = reducedMotion
        ? 0
        : getSimulationTime(state.clock.elapsedTime);

      const pulse = 1 + Math.sin(time * 2.4) * 0.04;

      if (layout.hasGlow && glowRef.current) {
        glowRef.current.scale.setScalar(enemySize * layout.glowScale * pulse);
      }

      if (layout.hasMissingOut && veilRef.current && veilMeshRef.current) {
        // The veil "phases": it breathes on a slower cycle (the sheet swells
        // and its opacity brightens with the same breath), and the wisp field
        // drifts, sways and shimmers on the simulation clock — so it freezes
        // with the world on pause, and reduced motion pins it to the still
        // t = 0 veil. Tier widens the sheet and brightens the wisps.
        const veilTime = reducedMotion
          ? 0
          : getSimulationTime(state.clock.elapsedTime);
        // Billboard the group: face the camera (the group's local quaternion
        // undoes the enemy's world rotation and turns toward the camera), so
        // the flat sheet always reads as a ghost form behind the body from any
        // angle (the same hand-rolled billboard the health bar uses).
        state.camera.getWorldQuaternion(veilCameraQuat.current);
        veilRef.current.getWorldQuaternion(veilGroupQuat.current);
        getBillboardLocalQuaternion(
          veilGroupQuat.current,
          veilCameraQuat.current,
          veilRef.current.quaternion
        );
        const veilBreath = (1 + Math.sin(veilTime * 2.4)) / 2;
        veilMeshRef.current.scale.setScalar(
          enemySize *
            (1.0 +
              (layout.missingOutTier - 1) * GHOST_VEIL_TIER_STEP +
              veilBreath * GHOST_VEIL_BREATH)
        );
        const material = veilMeshRef.current.material as ShaderMaterial;
        material.uniforms["uTime"].value = veilTime;
        material.uniforms["uTier"].value = layout.missingOutTier;
        material.uniforms["uOpacity"].value =
          GHOST_VEIL_OPACITY_BASE +
          (layout.missingOutTier - 1) * GHOST_VEIL_OPACITY_STEP +
          0.25 * veilBreath;
      }

      if (layout.hasRegen) {
        // Per-tier ring scale keeps the band hugging the body and a touch
        // wider each tier; the same value anchors the glow stream to the band.
        const ringScale =
          REGEN_RING_SCALE_BASE +
          (layout.regenTier - 1) * REGEN_RING_SCALE_STEP;
        if (ringRef.current) {
          ringRef.current.scale.setScalar(enemySize * ringScale * pulse);
        }
        // The wave band follows the ring's per-tier scale; its top vertices
        // (the crest) travel around the ring on the simulation clock.
        if (regenWaveRef.current) {
          regenWaveRef.current.scale.setScalar(enemySize * ringScale * pulse);
          const wavePositions = regenWaveGeometry?.getAttribute(
            "position"
          ) as BufferAttribute | undefined;
          if (wavePositions) {
            for (let i = 0; i < REGEN_WAVE_SEGMENTS; i += 1) {
              wavePositions.setY(
                i * 4 + 2,
                regenWaveCrest((i + 1) * REGEN_WAVE_DELTA, waveTime)
              );
              wavePositions.setY(
                i * 4 + 3,
                regenWaveCrest(i * REGEN_WAVE_DELTA, waveTime)
              );
            }
            wavePositions.needsUpdate = true;
          }
        }
        const points = regenPointsRef.current;
        if (points) {
          const { position, aProgress } = points.geometry.attributes as {
            position: BufferAttribute;
            aProgress: BufferAttribute;
          };
          const posArray = position.array as Float32Array;
          const progressArray = aProgress.array as Float32Array;
          const particleCount = layout.regenParticleCount;
          // Only the tier's points are drawn (the shared buffer is sized for
          // the max tier).
          points.geometry.setDrawRange(0, particleCount);
          for (let i = 0; i < particleCount; i++) {
            const progress = (time * 0.8 + i / particleCount) % 1;
            // Each point is anchored to a fixed angle on the ring and slowly
            // spirals as it climbs, so the stream reads as emanating from the
            // ring itself (the radius drifts out slightly with the climb).
            const angle =
              i * ((Math.PI * 2) / particleCount) + time * 0.25;
            const radius =
              enemySize * ringScale * (0.98 + progress * 0.12);
            posArray[i * 3] = Math.cos(angle) * radius;
            posArray[i * 3 + 1] = enemySize * (0.05 + progress * 1.4);
            posArray[i * 3 + 2] = Math.sin(angle) * radius;
            progressArray[i] = progress;
          }
          position.needsUpdate = true;
          aProgress.needsUpdate = true;
          // Match three's size-attenuation scale (half the viewport height) so
          // the glow points shrink with distance exactly like the scene.
          const material = points.material as ShaderMaterial;
          material.uniforms["uScale"].value = state.size.height * 0.5;
        }
      }
    });

    if (upgradeStacks.length === 0) return null;

    return (
      <group>
        {/* The parent enemy group is already oriented along the path (local
            +x = travel direction, +y = surface normal), so the shield plates
            sit on the +x side (in front) and the swift straps trail on the
            -x side; their constant per-tier offsets are baked into the merged
            geometries above, so the direction group needs no per-frame work. */}
        {(shieldGeometry || strapGeometry) && (
          <group ref={dirGroupRef}>
            {shieldGeometry && (
              <mesh
                geometry={shieldGeometry}
                material={getEmissiveMaterial(layout.shieldColor, 0.95, 0.9)}
              />
            )}
            {strapGeometry && <mesh geometry={strapGeometry} material={STRAP_MATERIAL} />}
          </group>
        )}

        {layout.hasGlow && (
          <mesh
            ref={glowRef}
            position={[0, enemySize * 0.5, 0]}
            scale={enemySize * layout.glowScale}
            geometry={GLOW_SHELL_GEOMETRY}
            material={getEmissiveMaterial(
              layout.glowColor,
              layout.glowOpacity,
              1.2
            )}
          />
        )}

        {layout.hasMissingOut && (
          // The group is billboarded each frame (it faces the camera), so the
          // quad inside it — pushed back along local -z, away from the camera
          // and behind the body — lies as a soft wisp sheet just behind the
          // enemy from any angle. The group is centered a touch below the
          // body's midpoint so the halo hugs the silhouette (it peeks a touch
          // around the edges and above the head, and dissolves into the ground
          // below the feet) instead of standing up as a separate flame; the
          // frame loop drives the quad's scale (the tier width and the breath)
          // and the shader uniforms (the drift, sway, shimmer and the
          // breathing opacity).
          <group ref={veilRef} position={[0, enemySize * GHOST_VEIL_CENTER_Y, 0]}>
            <mesh
              ref={veilMeshRef}
              position={[0, 0, -enemySize * 0.35]}
              scale={enemySize}
              geometry={GHOST_VEIL_GEOMETRY}
              material={getGhostVeilMaterial(
                layout.missingOutColor,
                layout.missingOutTier
              )}
            />
          </group>
        )}

        {layout.hasRegen && (
          <>
            <mesh
              ref={ringRef}
              // The group origin is the enemy's feet (on the path surface); the
              // tiny +y keeps the flat ring just above the path to avoid
              // z-fighting. The frame loop drives the per-tier scale.
              position={[0, 0.03 * enemySize, 0]}
              scale={
                enemySize *
                (REGEN_RING_SCALE_BASE +
                  (layout.regenTier - 1) * REGEN_RING_SCALE_STEP)
              }
              geometry={REGEN_RING_GEOMETRY}
              material={getRegenRingMaterial(layout.regenColor)}
            />
            {/* The animated wave band standing on the ring line (the same
                traveling-swell effect as the selected tower's range wall),
                fading to transparent at the crest. The frame loop drives the
                crest and the per-tier scale. */}
            <mesh
              ref={regenWaveRef}
              position={[0, 0.03 * enemySize, 0]}
              scale={
                enemySize *
                (REGEN_RING_SCALE_BASE +
                  (layout.regenTier - 1) * REGEN_RING_SCALE_STEP)
              }
              geometry={regenWaveGeometry}
              material={getRegenWaveMaterial(layout.regenColor)}
            />
            {/* One `Points` object (one draw call) for the whole stream: the
                per-tier count is driven by `drawRange` and the point
                positions/progress by the frame loop above. */}
            <points
              ref={regenPointsRef}
              geometry={regenPointGeometry}
              material={getRegenPointMaterial(layout.regenColor)}
              frustumCulled={false}
            />
          </>
        )}
      </group>
    );
  }
);

UpgradeEffect.displayName = "UpgradeEffect";
