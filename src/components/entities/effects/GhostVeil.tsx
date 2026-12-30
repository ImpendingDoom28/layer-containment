import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Euler,
  FrontSide,
  NoColorSpace,
  NormalBlending,
  CylinderGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  Texture,
  TextureLoader,
  type Mesh,
} from "three";

import ghostVeilSilhouetteUrl from "./assets/ghost-veil-silhouette.png?inline";
import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import { useSimulationClock } from "../../../core/contexts/SimulationClockContext";
import { type UpgradePartProps } from "./upgradeLayout";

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
      const field = Math.max(0, Math.min(1, rawMist * 1.15 - 0.08));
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

export const GhostVeil = ({ enemySize, layout }: UpgradePartProps) => {
  const reducedMotion = useReducedMotion();
  const { getSimulationTime } = useSimulationClock();
  const veilMeshRef = useRef<Mesh>(null);
  // The closed cylinder has three draw groups (sides, top cap, bottom cap).
  const veilMaterials = useMemo(
    () =>
      layout.hasMissingOut
        ? [
            getGhostVeilMaterial(layout.missingOutColor, layout.missingOutTier),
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

  useFrame((state) => {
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
  });
  return (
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
  );
};
