import { useFrame } from "@react-three/fiber";
import { FC, memo, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  FrontSide,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  NormalBlending,
  CylinderGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  Texture,
  TextureLoader,
  Vector3,
  Box3,
  BufferGeometry,
  type Group,
  type Mesh,
  type Points,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
// Inlined as a data URL (the mask is ~22 KB of flat colors): it ships
// inside the cached bundle, so a Missing Out enemy renders its veil on first
// use even when the device is offline (a hashed file asset would be a
// runtime request the service worker does not precache).
import ghostVeilSilhouetteUrl from "./assets/ghost-veil-silhouette.png?inline";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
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
// missing-out veil is the exception: it is a custom-shaded shell whose wisp
// bands, drift, sway and opacity all run per frame, so it animates through its
// own shader uniforms.
const materialCache = new Map<string, MeshStandardMaterial>();

// The missing-out "ghost veil": a soft ethereal cylinder shell wrapping the
// body — the crown rises just above the head, the hem dissolves toward the
// feet — like the spectral form the enemy is half-materialized into. The
// shell's face (eyes, mouth) is yaw-billboarded to the camera each frame and
// stays vertical, so the ghost reads upright from any angle while the body
// shows through it and occludes the shell's far side (depthTest on, no depth
// write), which gives the veil real depth: front of the ghost in front of the
// body, back behind it. One shared open-ended cylinder, one shader program;
// per-color materials carry the tint and two textures — a static ghost
// silhouette (authored in Blender, so the shape is a proper ghost: rounded
// crown, straight sides, wavy tattered hem) and a canvas-baked noise field
// (the mist). The animation is time-based (uTime): the mist scrolls upward
// and sways inside the fixed silhouette, so every enemy reads as a stable
// ghost form with vapor flowing through it. Tier rides in a static
// per-enemy uniform (uTier) that widens and brightens the veil.
// Rest dimensions of the shell in body-radius (`enemySize`) units. The body
// is a group at [0, size/2, 0] holding a model recentered on its bounding-box
// center (the fallback is a unit sphere scaled to radius `size`), so the
// body's vertical center sits at y = 0.5 * size (it spans [-0.5, 1.5] * size).
// The shell hugs the body tightly (2% above the widest extent — the fallback
// sphere's radius — so it never clips the model) and is centered on the same
// point, so it reads as a mist clinging to the enemy rather than a loose
// shell. Per-frame scale adds the tier width and the breathing swell.
const GHOST_VEIL_RADIUS = 1.02;
const GHOST_VEIL_HEIGHT = 2.0;
const GHOST_VEIL_OPACITY_BASE = 0.125;
const GHOST_VEIL_OPACITY_STEP = 0.0125;
const GHOST_VEIL_TIER_STEP = 0.05;
const GHOST_VEIL_BREATH = 0.03;
// The group sits on the body's vertical center (y = 0.5 * size) so the shell
// wraps the whole body instead of floating above it.
const GHOST_VEIL_CENTER_Y = 0.5;
// A closed cylinder: the full-bleed ghost mask (white field, tattered hem,
// face) wraps the sides, and the bottom cap seals the open end so nothing
// shows through the hollow — the shell reads as a solid spectral volume.
// The top cap stays in the geometry (group 1) but its material is set
// invisible, so the crown is open: the mist is a hood, not a hat. The radius
// sits just above the body's horizontal extent with depthTest on: the
// fallback body is an opaque sphere of radius `enemySize` whose center sits
// at the shell's center, and the loaded models never reach farther than
// `enemySize` from it, so 1.02 * enemySize keeps the shell outside any body
// while hugging it as closely as depthTest allows. The sides render
// double-sided: the far half of the shell is behind the body (depth-tested
// out) from the front, and with the crown open a FrontSide cull left a visible
// gap in the mist from high and behind camera angles — the interior wall
// restores the full silhouette from every direction.
const GHOST_VEIL_GEOMETRY: CylinderGeometry = new CylinderGeometry(
  GHOST_VEIL_RADIUS,
  GHOST_VEIL_RADIUS,
  GHOST_VEIL_HEIGHT,
  48,
  1,
  false
);
// The shell's face sits at the mask's center, which the shader's half-tile
// UV offset lands on the cylinder's u = 0 edge (local +z). A fixed quarter
// turn around +y points +z at the enemy's local +x — the model's nose, i.e.
// the direction of travel — so the ghost faces the way the enemy walks,
// static and camera-independent (no per-frame billboard).
const GHOST_VEIL_FACING = new Quaternion().setFromEuler(
  new Euler(0, Math.PI / 2, 0)
);

// The ghost's *shape*: a static full-bleed mask baked in Blender — the whole
// tile is the ghost (so a wrapped shell reads solid), with the face at the
// center and a tattered hem band along the skirt. It anchors the veil to the
// enemy: the shape does not scroll, so the ghost reads as a stable spectral
// form while the mist inside it flows. `?inline` resolves to a data URL (the
// mask ships inside the cached bundle, so the veil works offline on first
// use); in node (RTTR) the loader is skipped and the shape uniform is null —
// the shader then sees no shape and draws nothing, which is fine for the test.
let ghostVeilShape: Texture | null | undefined;
const getGhostVeilShape = (): Texture | null => {
  if (ghostVeilShape !== undefined) return ghostVeilShape;
  if (typeof document === "undefined") {
    ghostVeilShape = null;
    return ghostVeilShape;
  }
  const shape = new TextureLoader().load(ghostVeilSilhouetteUrl);
  // It is a mask, not a color image: keep the values linear.
  shape.colorSpace = NoColorSpace;
  shape.wrapS = shape.wrapT = ClampToEdgeWrapping;
  ghostVeilShape = shape;
  return shape;
};

// The flowing *mist*: a seamless, tiling noise field (two value-noise
// octaves, the low one stretched horizontally so it reads as long wisp
// bands) that the shader scrolls upward. It carries no silhouette of its
// own — the ghost shape above decides where the mist is visible, so the
// mist can be a plain tileable field and its edges never show. The noise is
// sampled on a torus (wrapped), so the scrolled texture never shows a seam.
// Built once in the browser; in node (RTTR) `document` is absent and the
// map is omitted — the shader still runs there on a clear texture.
let ghostVeilMist: CanvasTexture | null = null;
const getGhostVeilMist = (): CanvasTexture | null => {
  if (ghostVeilMist) return ghostVeilMist;
  if (typeof document === "undefined") return null;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const smoothstep = (t: number): number => {
    const clamped = Math.max(0, Math.min(1, t));
    return clamped * clamped * (3 - 2 * clamped);
  };
  // One torus-wrapped value-noise lattice per octave; the corner wrap keeps
  // the field periodic, so the scrolled texture never shows a seam. The band
  // octave is stretched horizontally (fewer cells in u), so the noise reads
  // as long horizontal wisp bands — flowing mist — while the detail octave
  // keeps the edges from looking flat.
  const octave = (cellsX: number, cellsY: number) => {
    const lattice: number[] = [];
    for (let i = 0; i < cellsX * cellsY; i += 1) lattice.push(Math.random());
    const at = (x: number, y: number): number =>
      lattice[
        ((((x + 1) % cellsX) + cellsX) % cellsX) * cellsY +
          ((((y + 1) % cellsY) + cellsY) % cellsY)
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
  };
  const bandNoise = octave(4, 12);
  const detailNoise = octave(12, 12);
  const imageData = context.createImageData(size, size);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = px / (size - 1);
      const v = 1 - py / (size - 1);
      const rawMist =
        bandNoise(u * 4, v * 12) * 0.7 + detailNoise(u * 12, v * 12) * 0.3;
      // The field is even across the tile (the ghost shape masks it), so it
      // only needs to vary enough to read as drifting vapor.
      const field = Math.max(
        0,
        Math.min(1, rawMist * 1.15 - 0.08)
      );
      // The ghost's own hue (tinted white-blue) in rgb, the mist amount in
      // alpha: the shader multiplies shape x (base fill + mist) x opacity,
      // so the result stays linear in alpha — a steady ghost form with
      // drifting vapor, not hot spots.
      const index = (py * size + px) * 4;
      imageData.data[index] = 235;
      imageData.data[index + 1] = 242;
      imageData.data[index + 2] = 255;
      imageData.data[index + 3] = 255 * field;
    }
  }
  context.putImageData(imageData, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  ghostVeilMist = texture;
  return texture;
};

// The veil's fragment program: the ghost is a wisp of mist around the
// enemy — its silhouette edges ripple slowly (the tattered hem undulates),
// and the wisp field inside drifts upward with a gentle lateral sway, so
// the whole form flows like vapor rather than standing still. The texture
// carries the ghost's hue (rgb, tinted white-blue) and the mist amount
// (alpha); the alpha stays linear in the fields — no hot spots. uOpacity
// scales the overall strength (it breathes per frame) and the color
// brightens slightly with the field and the tier.
const GHOST_VEIL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GHOST_VEIL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uShape;
  uniform sampler2D uMist;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uTier;
  uniform float uOpacity;
  // 1.0 on the end caps (plain mist sheet, no face) and 0.0 on the sides.
  uniform float uCap;
  varying vec2 vUv;
  void main() {
    // The ghost shape is anchored to the enemy but *not* rigid: its edges
    // (the tattered hem, the crown) ripple slowly — one wave around the
    // circumference traveling along it, plus a vertical bob with two waves
    // around — so the silhouette undulates like mist while the face (the
    // mask's center) stays put. The mask is full-bleed (the whole tile is
    // the ghost), so the shell reads as a solid volume; the half-tile
    // offset lands the face on the cylinder's u = 0 edge (local +z), which
    // the fixed quarter turn points at the enemy's heading (local +x). The
    // caps (uCap) ignore the shape entirely and are a plain mist sheet,
    // sealing the cylinder ends.
    // Two ripples at different speeds: a slow primary traveling around the
    // circumference (one wave) plus a faster, finer second (two waves), so
    // the edges undulate like drifting mist instead of a single uniform
    // wobble. The ripple is held out around the face (the mask's center) so
    // the eyes keep looking the way the enemy walks; only the silhouette
    // (the tattered hem, the sides, the crown) waves.
    float baseU = fract(vUv.x + 0.5);
    float ripple = 0.035 * sin(vUv.y * 6.2831 + uTime * 0.3)
      + 0.012 * sin(vUv.y * 12.566 - uTime * 0.7);
    float faceHold = 1.0 - smoothstep(0.08, 0.30, abs(baseU - 0.5));
    float shapeUvX = fract(baseU + ripple * faceHold);
    // A slow vertical bob gives the whole sheet a gentle sway.
    float shapeUvY = vUv.y + 0.03 * sin(vUv.x * 12.566 + uTime * 0.45);
    float shape = uCap > 0.5
      ? 1.0
      : texture2D(uShape, vec2(shapeUvX, shapeUvY)).r;
    // The mist drifts upward (the texture tiles seamlessly, so the scroll
    // never shows a seam) and sways with a slow lateral wave. Sampling from
    // decreasing v over time moves the features up the sheet.
    vec2 uv = vUv - vec2(0.0, 0.045) * uTime;
    uv.x += sin(vUv.y * 4.0 + uTime * 0.55) * 0.035;
    vec4 mist = texture2D(uMist, uv);
    // A very slight, slow shimmer keeps the ghost alive without flicker.
    float shimmer = 0.94 + 0.06 * sin(uTime * 1.3 + vUv.x * 3.0);
    // A lighter base fill (25%) under the mist keeps the ghost translucent
    // and wispy — the vapor bands, not a flat sheet, carry its body — while
    // the product stays linear in the fields (no hot spots).
    float alpha = shape * (0.25 + 0.75 * mist.a) * uOpacity * shimmer;
    if (alpha < 0.003) discard;
    // The color brightens a little where the mist is dense and with tier.
    float glow = 0.9 + 0.2 * mist.a * (0.6 + 0.4 * uTier);
    gl_FragColor = vec4(uColor * mist.rgb * glow, alpha);
  }
`;
// One material per (tint, tier, cap): every missing-out enemy of the same
// color and tier shares the program, the wisp texture, and the animation
// uniforms. The animation runs on a single shared clock (uTime), but uTier
// and uOpacity are written per frame and differ by tier — a per-color cache
// would hand every tier the same material and the last frame's write would
// win for all of them, so each tier gets its own instance (a handful at
// most). The `cap` variant (uCap = 1) is the bottom cap's flat mist sheet;
// the `topCap` variant reuses the cap program but is never drawn (the crown
// is open). The node (RTTR) never compiles the shader.
const ghostVeilMaterialCache = new Map<string, ShaderMaterial>();
const getGhostVeilMaterial = (
  color: string,
  tier: number,
  variant: "side" | "cap" | "topCap" = "side"
): ShaderMaterial => {
  const key = `ghostVeil|${color}|${tier}|${variant}`;
  const entry = ghostVeilMaterialCache.get(key);
  if (entry) return entry;
  const material = new ShaderMaterial({
    vertexShader: GHOST_VEIL_VERTEX_SHADER,
    fragmentShader: GHOST_VEIL_FRAGMENT_SHADER,
    uniforms: {
      uShape: { value: getGhostVeilShape() as Texture },
      uMist: { value: getGhostVeilMist() as Texture },
      uColor: { value: new Color(color) },
      uTime: { value: 0 },
      uTier: { value: tier },
      uOpacity: { value: GHOST_VEIL_OPACITY_BASE },
      uCap: { value: variant === "side" ? 0 : 1 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    // The sides are double-sided so the shell's interior wall renders behind
    // the body from every camera angle; the caps stay single-sided (the
    // bottom cap faces down, the top one is never drawn).
    side: variant === "side" ? DoubleSide : FrontSide,
    blending: NormalBlending,
  });
  // The top cap (geometry group 1) stays in the shared closed cylinder but
  // is never rendered, leaving the crown open.
  material.visible = variant !== "topCap";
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
 * - Missing Out: an animated ghost veil lying gently over the body — a solid,
 *   closed ghost shell (the spectral form the enemy half-materializes into,
 *   facing the direction it walks) whose mist drifts upward, sways and
 *   shimmers while its opacity breathes, so it reads as a gentle ethereal
 *   form rather than a hard shell.
 */
export const UpgradeEffect: FC<UpgradeEffectProps> = memo(
  ({ enemySize, upgradeStacks }) => {
    const reducedMotion = useReducedMotion();
    const { getSimulationTime, getTimeScale } = useSimulationClock();
    const enemyUpgrades = useGameStore(enemyUpgradesSelector);
    const timeRef = useRef(0);
    const dirGroupRef = useRef<Group>(null);
    const glowRef = useRef<Mesh>(null);
    // The ghost veil is a closed shell wrapping the body with the face fixed
    // to the enemy's heading (a static quarter turn on the group); the frame
    // loop only drives the shell's scale (the tier width and the breath) and
    // the side shader's uniforms (the drift, sway, shimmer and opacity).
    const veilMeshRef = useRef<Mesh>(null);
    const ringRef = useRef<Mesh>(null);
    const regenWaveRef = useRef<Mesh>(null);
    const regenPointsRef = useRef<Points>(null);

    const layout = useMemo(
      () => buildEffectLayout(upgradeStacks, enemyUpgrades),
      [upgradeStacks, enemyUpgrades]
    );

    // The closed cylinder has three draw groups (sides, top cap, bottom
    // cap): the sides carry the ghost face, the bottom cap is a plain flat
    // mist sheet, and the top cap's material is invisible (the crown is
    // open). The materials are per-tier cached, so the array itself is
    // stable for the lifetime of the stack.
    const veilMaterials = useMemo(
      () =>
        layout.hasMissingOut
          ? [
              getGhostVeilMaterial(
                layout.missingOutColor,
                layout.missingOutTier
              ),
              getGhostVeilMaterial(
                layout.missingOutColor,
                layout.missingOutTier,
                "topCap"
              ),
              getGhostVeilMaterial(
                layout.missingOutColor,
                layout.missingOutTier,
                "cap"
              ),
            ]
          : [],
      [layout]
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

      if (layout.hasMissingOut && veilMeshRef.current) {
        // The veil "phases": it breathes on a slower cycle (the shell swells
        // and brightens with the same breath), and the wisp field drifts
        // upward, sways and shimmers on the simulation clock — so it freezes
        // with the world on pause, and reduced motion pins it to the still
        // t = 0 veil. Tier widens the shell and brightens the wisps.
        const veilTime = reducedMotion
          ? 0
          : getSimulationTime(state.clock.elapsedTime);
        // The breath is a slow, gentle swell (a ~4 s cycle, small amplitude):
        // it must read as the ghost easing, not as a flickering pulse.
        const veilBreath = (1 + Math.sin(veilTime * 1.5)) / 2;
        veilMeshRef.current.scale.setScalar(
          enemySize *
            (1.0 +
              (layout.missingOutTier - 1) * GHOST_VEIL_TIER_STEP +
              veilBreath * GHOST_VEIL_BREATH)
        );
        // The sides carry the animated face (uTime/uTier ride the breath);
        // the bottom cap is a flat sheet whose only varying uniform is the
        // same breathing opacity. (The top cap, slot 1, is invisible.)
        const material = veilMaterials[0];
        const capMaterial = veilMaterials[2];
        material.uniforms["uTime"].value = veilTime;
        material.uniforms["uTier"].value = layout.missingOutTier;
        // The opacity rides the same slow breath but with a shallow swing
        // (±0.015 around the base), so the veil brightens and settles without
        // strobing.
        const veilOpacity =
          GHOST_VEIL_OPACITY_BASE +
          (layout.missingOutTier - 1) * GHOST_VEIL_OPACITY_STEP +
          0.03 * veilBreath;
        material.uniforms["uOpacity"].value = veilOpacity;
        capMaterial.uniforms["uOpacity"].value = veilOpacity;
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
          // The closed shell is centered on the body's midpoint so it wraps
          // the whole body (crown just above the head, hem toward the feet).
          // The fixed quarter turn (`GHOST_VEIL_FACING`) points the ghost's
          // face at the enemy's heading (local +x, the direction of travel),
          // so it faces the way the enemy walks — static, no camera
          // tracking. The frame loop drives the shell's scale (the tier width
          // and the breath) and the shader uniforms (the upward drift, sway,
          // shimmer and the breathing opacity).
          <mesh
            ref={veilMeshRef}
            position={[0, enemySize * GHOST_VEIL_CENTER_Y, 0]}
            quaternion={GHOST_VEIL_FACING}
            scale={enemySize}
            geometry={GHOST_VEIL_GEOMETRY}
            material={veilMaterials}
          />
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
