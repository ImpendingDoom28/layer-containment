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
// Inlined as a data URL so the veil works offline (hashed assets miss the SW precache).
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
} from "./primitives/UpgradeVisualGeometries";
import {
  STRAP_PLANE_GEOMETRY,
  getStrapMaterial,
} from "./primitives/sharedEffectAssets";

type UpgradeEffectProps = {
  enemySize: number;
  upgradeStacks: EnemyUpgradeStack[];
};

const FALLBACK_COLOR = "#ffffff";
// Ring geometry is unit radius; the tier scale keeps it clear of the body.
const REGEN_RING_SCALE_BASE = 1.04;
const REGEN_RING_SCALE_STEP = 0.05;
// More glow points per tier; faster rise than before so the stream doesn't sit on the enemy.
const REGEN_PARTICLE_BASE = 4;
const REGEN_PARTICLE_STEP = 2;
const REGEN_POINT_SIZE = 0.22;
const REGEN_POINT_SIZE_GROWTH = 1.0;

// Same crisp basic material as the selected tower's range circle, tinted with
// the upgrade color. Cached per color; never disposed (app-lifetime, tiny).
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

// One material per (color, opacity, intensity): per-enemy animation lives on
// the meshes, never on the shared material. The missing-out veil is the
// exception — a custom-shaded shell animated through its own shader uniforms.
const materialCache = new Map<string, MeshStandardMaterial>();

// The missing-out "ghost veil": a cylinder shell wrapping the body (depthTest
// on, no depth write). Two textures: a static Blender ghost silhouette and a
// canvas-baked noise field (the mist) animated by uTime; uTier widens/brightens.
// Dimensions in body-radius (`enemySize`) units: the body spans [-0.5, 1.5] *
// size vertically (centered at y = 0.5 * size); the shell hugs it tightly.
const GHOST_VEIL_RADIUS = 1.02;
const GHOST_VEIL_HEIGHT = 2.0;
const GHOST_VEIL_OPACITY_BASE = 0.125;
const GHOST_VEIL_OPACITY_STEP = 0.0125;
const GHOST_VEIL_TIER_STEP = 0.05;
const GHOST_VEIL_BREATH = 0.03;
// Sits on the body's vertical center (y = 0.5 * size) so the shell wraps the
// whole body.
const GHOST_VEIL_CENTER_Y = 0.5;
// Closed cylinder: the bottom cap seals the open end; the top cap (group 1) is
// invisible — the crown is open. Radius 1.02 keeps the shell just outside the
// body. Sides are double-sided: FrontSide culling left a visible gap from
// high/behind angles.
const GHOST_VEIL_GEOMETRY: CylinderGeometry = new CylinderGeometry(
  GHOST_VEIL_RADIUS,
  GHOST_VEIL_RADIUS,
  GHOST_VEIL_HEIGHT,
  48,
  1,
  false
);
// The mask's face lands on the cylinder's u = 0 edge (local +z); this fixed
// quarter turn points it at the enemy's heading (local +x) — no per-frame billboard.
const GHOST_VEIL_FACING = new Quaternion().setFromEuler(
  new Euler(0, Math.PI / 2, 0)
);

// The ghost's *shape*: a static full-bleed Blender mask (whole tile is the
// ghost, face at center, tattered hem). In node (RTTR) the loader is skipped
// and the shape uniform is null — the shader draws nothing, fine for tests.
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

// The flowing *mist*: a seamless tiling noise field (two value-noise octaves,
// the low one stretched into long wisp bands) scrolled upward by the shader.
// It carries no silhouette — the shape above decides where the mist is
// visible. In node (RTTR) `document` is absent and the map is omitted.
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
  // Torus-wrapped value-noise lattice per octave (corner wrap keeps the field
  // periodic — no seam when scrolled); the band octave is stretched
  // horizontally so the noise reads as long wisp bands.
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
      // Even across the tile (the shape masks it): just needs to vary as drifting vapor.
      const field = Math.max(
        0,
        Math.min(1, rawMist * 1.15 - 0.08)
      );
      // Ghost hue in rgb, mist amount in alpha; the shader multiplies
      // shape x (base + mist) x opacity, staying linear in alpha — no hot spots.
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

// The veil's fragment program: silhouette edges ripple, the mist drifts upward
// with a lateral sway, uOpacity breathes per frame, the color brightens with
// the field and tier. Alpha stays linear in the fields — no hot spots.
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
    // Two ripples at different speeds travel along the silhouette but are held
    // out around the face (the mask's center) so the eyes keep looking the way
    // the enemy walks. Caps (uCap) ignore the shape — a plain mist sheet.
    float baseU = fract(vUv.x + 0.5);
    float ripple = 0.035 * sin(vUv.y * 6.2831 + uTime * 0.3)
      + 0.012 * sin(vUv.y * 12.566 - uTime * 0.7);
    float faceHold = 1.0 - smoothstep(0.08, 0.30, abs(baseU - 0.5));
    float shapeUvX = fract(baseU + ripple * faceHold);
    // A slow vertical bob gives the sheet a gentle sway.
    float shapeUvY = vUv.y + 0.03 * sin(vUv.x * 12.566 + uTime * 0.45);
    float shape = uCap > 0.5
      ? 1.0
      : texture2D(uShape, vec2(shapeUvX, shapeUvY)).r;
    // Sampling from decreasing v over time moves the mist up the sheet.
    vec2 uv = vUv - vec2(0.0, 0.045) * uTime;
    uv.x += sin(vUv.y * 4.0 + uTime * 0.55) * 0.035;
    vec4 mist = texture2D(uMist, uv);
    // Slight slow shimmer keeps the ghost alive without flicker.
    float shimmer = 0.94 + 0.06 * sin(uTime * 1.3 + vUv.x * 3.0);
    // A lighter base fill (25%) under the mist keeps the ghost wispy; the
    // product stays linear in alpha (no hot spots).
    float alpha = shape * (0.25 + 0.75 * mist.a) * uOpacity * shimmer;
    if (alpha < 0.003) discard;
    // Brightens a little where the mist is dense and with tier.
    float glow = 0.9 + 0.2 * mist.a * (0.6 + 0.4 * uTier);
    gl_FragColor = vec4(uColor * mist.rgb * glow, alpha);
  }
`;
// One material per (tint, tier, cap): uTier/uOpacity are written per frame and
// differ by tier, so a per-color cache would let the last write win for every
// tier. Node (RTTR) never compiles the shader.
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
    // Sides double-sided so the interior wall renders behind the body from
    // every angle; caps stay single-sided.
    side: variant === "side" ? DoubleSide : FrontSide,
    blending: NormalBlending,
  });
  // The top cap (geometry group 1) is never rendered, leaving the crown open.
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

// One soft radial-gradient sprite shared by every regen glow point. Lazily
// created so DOM-less (node) tests never touch `document`.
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

// Billboarding point sprites instead of faceted spheres (the old low-poly
// SphereGeometry read as chunky dots): additively blended so overlapping
// points merge into a stream. One `Points` per enemy; point size follows
// three's size-attenuation convention so points shrink with distance.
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
    // The glow texture always exists in the browser; node never compiles this shader.
    // Fade in on spawn and out on the way up so the stream reads as a plume.
    float alpha = 0.85 * sin(vProgress * 3.14159265359);
    gl_FragColor = vec4(uColor, alpha);
    gl_FragColor *= texture2D(uMap, gl_PointCoord);
  }
`;
// One Points material per color (tinted by the upgrade's indicator color);
// never disposed (app-lifetime, tiny).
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
// Buffer sized for the max tier; visible count set per enemy via drawRange.
// Attributes are mutated every frame, so each enemy owns its geometry (a shared
// one would clobber the others); disposed on unmount.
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
  // Static conservative bounds for the largest stream; the points are
  // `frustumCulled={false}`, so these only feed the enemy group's own
  // frustum-culling radius.
  const bounds = new Box3();
  bounds.min.set(-0.75, 0, -0.75);
  bounds.max.set(0.75, 0.85, 0.75);
  geometry.boundingBox = bounds;
  return geometry;
};

// The regen ring's animated wave: the same traveling-swelling band as the
// range wall (RangeFadeWall), built at unit radius and scaled per enemy.
const REGEN_WAVE_SEGMENTS = 96;
const REGEN_WAVE_DELTA = (Math.PI * 2) / REGEN_WAVE_SEGMENTS;
// Scaled down to a gentle crest (~a fifth of the ring radius) — proportional
// to the ring because the geometry is unit-radius and scaled per enemy.
const REGEN_WAVE_HEIGHT = 0.25;
const REGEN_WAVE_BASE = 0.12;
const REGEN_WAVE_A1 = 0.45;
const REGEN_WAVE_K1 = 3;
const REGEN_WAVE_S1 = 1.2;
const REGEN_WAVE_A2 = 0.18;
const REGEN_WAVE_K2 = 7;
const REGEN_WAVE_S2 = 2.1;

// Same formula as RangeFadeWall's waveHeight: two counter-rotating sine
// components sharpened to crest-like peaks.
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
    // Per-vertex alpha: solid at the ring line, fading to 0 at the crest.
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

// One material per color (tinted additive, vertex alpha carries the crest
// fade); never disposed (app-lifetime, tiny).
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

// Bake per-part transforms into copies of shared geometries and merge into one
// static geometry: sources are only read, temp copies are disposed, the merged
// geometry is the caller's to dispose.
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
 * Physical upgrade visuals anchored to the enemy (no floating icons): shield
 * plates (Armored), a glow shell (Unstoppable), a ground ring with a rising
 * glow-point stream (Regenerating), trailing speed straps (Swift), and an
 * animated ghost veil (Missing Out).
 */
export const UpgradeEffect: FC<UpgradeEffectProps> = memo(
  ({ enemySize, upgradeStacks }) => {
    const reducedMotion = useReducedMotion();
    const { getSimulationTime, getTimeScale } = useSimulationClock();
    const enemyUpgrades = useGameStore(enemyUpgradesSelector);
    const timeRef = useRef(0);
    const dirGroupRef = useRef<Group>(null);
    const glowRef = useRef<Mesh>(null);
    const veilMeshRef = useRef<Mesh>(null);
    const ringRef = useRef<Mesh>(null);
    const regenWaveRef = useRef<Mesh>(null);
    const regenPointsRef = useRef<Points>(null);

    const layout = useMemo(
      () => buildEffectLayout(upgradeStacks, enemyUpgrades),
      [upgradeStacks, enemyUpgrades]
    );

    // The closed cylinder has three draw groups (sides, top cap, bottom cap).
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

    // Per-plate transforms are baked into one merged geometry per (tier,
    // size) — one draw call instead of one per plate; same for the straps.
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
          // Rotate the plate normal to the travel direction so the shield
          // face is perpendicular to the path.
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
          // Flat ribbon just above the ground (feet plane y = 0), trailing
          // behind the body.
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

    // Per-enemy buffer: positions + progress are mutated per frame.
    const regenPointGeometry = useMemo(
      () => (layout.hasRegen ? createRegenPointGeometry() : undefined),
      [layout.hasRegen]
    );
    useEffect(() => {
      return () => {
        regenPointGeometry?.dispose();
      };
    }, [regenPointGeometry]);

    // Per-enemy buffer: top vertices are mutated per frame.
    const regenWaveGeometry = useMemo(
      () => (layout.hasRegen ? createRegenWaveGeometry() : undefined),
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
      // On the simulation clock (freezes on pause; reduced motion pins t = 0).
      const waveTime = reducedMotion
        ? 0
        : getSimulationTime(state.clock.elapsedTime);

      const pulse = 1 + Math.sin(time * 2.4) * 0.04;

      if (layout.hasGlow && glowRef.current) {
        glowRef.current.scale.setScalar(enemySize * layout.glowScale * pulse);
      }

      if (layout.hasMissingOut && veilMeshRef.current) {
        // Simulation clock, so the veil freezes with the world on pause;
        // reduced motion pins it to the still t = 0 veil.
        const veilTime = reducedMotion
          ? 0
          : getSimulationTime(state.clock.elapsedTime);
        // Slow ~4 s breath cycle: reads as the ghost easing, not flickering.
        const veilBreath = (1 + Math.sin(veilTime * 1.5)) / 2;
        veilMeshRef.current.scale.setScalar(
          enemySize *
            (1.0 +
              (layout.missingOutTier - 1) * GHOST_VEIL_TIER_STEP +
              veilBreath * GHOST_VEIL_BREATH)
        );
        // Sides carry the animated face; the bottom cap varies only the
        // breathing opacity. (Top cap is invisible.)
        const material = veilMaterials[0];
        const capMaterial = veilMaterials[2];
        material.uniforms["uTime"].value = veilTime;
        material.uniforms["uTier"].value = layout.missingOutTier;
        // Shallow opacity swing (±0.015 around the base) — no strobing.
        const veilOpacity =
          GHOST_VEIL_OPACITY_BASE +
          (layout.missingOutTier - 1) * GHOST_VEIL_OPACITY_STEP +
          0.03 * veilBreath;
        material.uniforms["uOpacity"].value = veilOpacity;
        capMaterial.uniforms["uOpacity"].value = veilOpacity;
      }

      if (layout.hasRegen) {
        // The same ring scale anchors the glow stream to the band.
        const ringScale =
          REGEN_RING_SCALE_BASE +
          (layout.regenTier - 1) * REGEN_RING_SCALE_STEP;
        if (ringRef.current) {
          ringRef.current.scale.setScalar(enemySize * ringScale * pulse);
        }
        // The crest travels around the ring on the simulation clock.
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
          // Only the tier's points are drawn (buffer sized for the max tier).
          points.geometry.setDrawRange(0, particleCount);
          for (let i = 0; i < particleCount; i++) {
            const progress = (time * 0.8 + i / particleCount) % 1;
            // Each point spirals as it climbs, so the stream reads as
            // emanating from the ring.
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
          // Match three's size-attenuation scale (half the viewport height).
          const material = points.material as ShaderMaterial;
          material.uniforms["uScale"].value = state.size.height * 0.5;
        }
      }
    });

    if (upgradeStacks.length === 0) return null;

    return (
      <group>
        {/* The parent enemy group is oriented along the path (local +x =
            travel direction): shields in front (+x), straps trailing (-x),
            offsets baked into the merged geometries. */}
        {(shieldGeometry || strapGeometry) && (
          <group ref={dirGroupRef}>
            {shieldGeometry && (
              <mesh
                geometry={shieldGeometry}
                material={getEmissiveMaterial(layout.shieldColor, 0.95, 0.9)}
              />
            )}
            {strapGeometry && <mesh geometry={strapGeometry} material={getStrapMaterial()} />}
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
          // Centered on the body's midpoint; the fixed quarter turn points the
          // ghost's face at the heading.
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
              // Tiny +y keeps the flat ring just above the path surface to
              // avoid z-fighting.
              position={[0, 0.03 * enemySize, 0]}
              scale={
                enemySize *
                (REGEN_RING_SCALE_BASE +
                  (layout.regenTier - 1) * REGEN_RING_SCALE_STEP)
              }
              geometry={REGEN_RING_GEOMETRY}
              material={getRegenRingMaterial(layout.regenColor)}
            />
            {/* Animated wave band standing on the ring line (the range-wall
                traveling swell); the frame loop drives the crest. */}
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
            {/* One `Points` object (one draw call) for the whole stream. */}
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
