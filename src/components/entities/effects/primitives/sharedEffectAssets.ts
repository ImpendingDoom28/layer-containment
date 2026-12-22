import {
  AdditiveBlending,
  CanvasTexture,
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from "three";
import type { BufferGeometry, Material } from "three";

// Fixed-argument geometries for the short-lived effect primitives: they never
// change size at runtime, so one instance each is shared across every effect.

export const PARTICLE_SPHERE_05_GEOMETRY: BufferGeometry = new SphereGeometry(0.05, 8, 8);
export const PARTICLE_SPHERE_04_GEOMETRY: BufferGeometry = new SphereGeometry(0.04, 8, 8);
export const REGEN_PARTICLE_SPHERE_GEOMETRY: BufferGeometry = new SphereGeometry(0.06, 8, 8);
export const EFFECT_TORUS_OUTER_GEOMETRY: BufferGeometry = new TorusGeometry(0.3, 0.05, 8, 32);
export const EFFECT_TORUS_INNER_GEOMETRY: BufferGeometry = new TorusGeometry(0.25, 0.03, 8, 32);
export const SLOW_TORUS_GEOMETRY: BufferGeometry = new TorusGeometry(1, 0.024, 8, 32);
export const MEDIC_BURST_RING1_GEOMETRY: BufferGeometry = new TorusGeometry(1, 0.06, 8, 32);
export const MEDIC_BURST_RING2_GEOMETRY: BufferGeometry = new TorusGeometry(0.88, 0.04, 8, 32);
export const STRAP_PLANE_GEOMETRY: BufferGeometry = new PlaneGeometry(1, 1);

// Faded on *both* axes. A length-only fade left the side edges as hard cuts that
// additive blending rendered as bright slabs. In node (RTTR) `document` is absent
// and the map is omitted — the straps render solid there.
let strapFadeTexture: CanvasTexture | null = null;
let strapFadeTextureChecked = false;
const getStrapFadeTexture = (): CanvasTexture | null => {
  if (strapFadeTextureChecked) return strapFadeTexture;
  strapFadeTextureChecked = true;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 16;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const image = context.createImageData(64, 16);
  const lengthFade = (u: number): number =>
    u < 0.35
      ? u / 0.35
      : u > 0.65
        ? (1 - u) / 0.35
        : 1;
  const widthFade = (v: number): number => {
    const edge = Math.min(v, 1 - v);
    return edge < 0.25 ? (edge / 0.25) ** 2 : 1;
  };
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 64; x++) {
      const alpha = lengthFade(x / 63) * widthFade(y / 15);
      const offset = (y * 64 + x) * 4;
      image.data[offset] = 255;
      image.data[offset + 1] = 255;
      image.data[offset + 2] = 255;
      image.data[offset + 3] = Math.round(alpha * 255);
    }
  }
  context.putImageData(image, 0, 0);
  strapFadeTexture = new CanvasTexture(canvas);
  return strapFadeTexture;
};

// One shared additive white material for every speed strap, so they share one
// compiled program. `opacity` is driven through clones only where needed.
let strapMaterial: MeshBasicMaterial | null = null;
export const getStrapMaterial = (): MeshBasicMaterial => {
  if (!strapMaterial) {
    strapMaterial = new MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.4,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    const fade = getStrapFadeTexture();
    if (fade) strapMaterial.map = fade;
  }
  return strapMaterial;
};

// Keyed per (color, emissiveIntensity, opacity). `opacity` is driven per frame and
// must never be read back.
const particleMaterialCache = new Map<string, MeshStandardMaterial>();
export const getParticleMaterial = (
  color: string,
  emissiveIntensity: number,
  opacity: number
): MeshStandardMaterial => {
  const key = `${color}|${emissiveIntensity}|${opacity}`;
  let material = particleMaterialCache.get(key);
  if (!material) {
    material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    particleMaterialCache.set(key, material);
  }
  return material;
};

// Ring 1 is identical for every medic, so one shared instance; ring 2 stays per instance.
let medicRing1Material: Material | null = null;
export const getMedicRing1Material = (color: string): Material => {
  if (!medicRing1Material) {
    medicRing1Material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
  }
  return medicRing1Material;
};
