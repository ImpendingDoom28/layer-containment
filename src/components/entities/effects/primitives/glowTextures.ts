import { CanvasTexture } from "three";

// These maps live for the application lifetime, like the shared materials
// sampling them. A missing canvas in a headless renderer is not cached.
const radialGlow = (
  inner: number,
  innerAlpha: number,
  outer: number,
  outerAlpha: number
) => {
  let texture: CanvasTexture | null = null;
  return () => {
    if (texture || typeof document === "undefined") return texture;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(inner, `rgba(255,255,255,${innerAlpha})`);
    gradient.addColorStop(outer, `rgba(255,255,255,${outerAlpha})`);
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    texture = new CanvasTexture(canvas);
    return texture;
  };
};
export const getGlowTexture = radialGlow(0.3, 0.7, 0.7, 0.22);
export const getFlashTexture = radialGlow(0.25, 0.9, 0.6, 0.35);
export const getRegenGlowTexture = radialGlow(0.35, 0.65, 0.7, 0.2);
