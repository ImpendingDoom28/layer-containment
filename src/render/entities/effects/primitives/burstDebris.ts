import { Color, Euler, Quaternion, Vector3 } from "three";

import { getPlanetSphereMeshPositionY } from "../../../../game/level/planetSurfaceMapping";
import type { BurstKind } from "./burstSilhouettes";
import type { createBurstParticleBatch } from "./burstParticleBatch";

const HOT_COLOR = new Color("#ffe5b8");
const UP = new Vector3(0, 1, 0);

const hash = (index: number) => {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

export const createBurstDebris = (
  kind: BurstKind,
  tint: Color,
  origin: Vector3,
  surface: Quaternion,
  variation: number,
  spawnScale = 1,
  spawnCenter = 0
) => {
  const point = new Vector3();
  const scale = new Vector3();
  const rotation = new Quaternion();
  const euler = new Euler();
  const color = new Color();
  const pieces = Array.from({ length: 8 }, (_, i) => {
    const seed = i + 8 * variation;
    const angle = i * 2.39996 + hash(seed) * 0.68;
    const size = 0.55 + hash(seed + 29) * 0.66;
    const delay = hash(seed + 13) * 0.14;
    const reach = 0.64 + hash(seed + 37) * 0.54;
    return {
      x: Math.cos(angle),
      z: Math.sin(angle),
      angle,
      size,
      delay,
      reach,
    };
  });

  return (
    add: ReturnType<typeof createBurstParticleBatch>["add"],
    progress: number,
    detail: 0 | 1
  ) => {
    for (let i = 0; i < pieces.length; i += detail === 0 ? 1 : 2) {
      const { x, z, angle, size, delay, reach } = pieces[i];
      const p = Math.max(0, (progress - delay) / (1 - delay));
      let radial: number;
      let height: number;
      let alpha: number;
      let forward: number | undefined;
      if (kind === "death") {
        const spark = i % 3 === 1;
        const speed = spark ? 1.24 : reach;
        radial = 0.07 + 0.58 * speed * p;
        height = Math.max(
          -0.085,
          0.14 + ((spark ? 0.84 : 1.22) * p - 1.43 * p * p) * 0.60
        );
        scale
          .set(
            spark ? 0.062 : 0.078,
            spark ? 0.016 : 0.041,
            spark ? 0.022 : 0.074
          )
          .multiplyScalar(size * 0.76);
        color.copy(tint);
        euler.set(p * (4.9 + size), angle + p * 4.5, p * 3.75);
        alpha = (spark ? 0.92 : 1) * Math.min(1, p * 17 + 0.3) * (1 - p * p);
      } else if (kind === "spawn") {
        radial = (0.14 + (0.27 + 0.10 * reach) * p) * spawnScale;
        forward = -0.11 + (0.53 + 0.22 * reach) * p;
        height = x * radial + spawnCenter * Math.min(1, p / 0.48);
        scale.set(0.035 + size * 0.028, 0.010, 0.010);
        color.copy(tint).lerp(HOT_COLOR, 0.19);
        euler.set(0, z * 0.33, -x * 0.33);
        alpha = Math.min(1, p * 12 + 0.2) * (1 - p) ** 1.1;
      } else if (kind === "sale") {
        radial = (0.49 + 0.08 * reach) * (1 - p) ** 2;
        height = 0.045 + (0.79 + 0.65 * reach) * p * p;
        scale.set(0.018, 0.036 + 0.054 * p, 0.019).multiplyScalar(size);
        color.copy(tint).lerp(HOT_COLOR, 0.28);
        euler.set(0, angle, 0);
        alpha = Math.min(1, p * 7 + 0.15) * (1 - p * p);
      } else {
        const reverse = 1 - p;
        radial = 0.60 + 0.48 * reach * reverse;
        height = 0.64 + delay * 2 + reverse * 0.35 - reverse * reverse * 0.82;
        scale.set(0.048, 0.084, 0.013).multiplyScalar(size);
        color.copy(tint);
        euler.set(z * reverse, angle + reverse, -x * reverse);
        alpha = 0.9 * (1 - p * p);
      }
      point
        .set(forward ?? x * radial, height, z * radial)
        .applyQuaternion(surface)
        .add(origin);
      rotation.setFromEuler(euler).premultiply(surface);
      add(point.x, point.y, point.z, color, alpha, rotation, scale);
    }
  };
};

export const getBurstSurface = (origin: Vector3, planetRadius: number) => {
  const surface = new Quaternion();
  if (planetRadius <= 0) return surface;
  const normal = new Vector3(
    origin.x,
    origin.y - getPlanetSphereMeshPositionY(planetRadius),
    origin.z
  ).normalize();
  return surface.setFromUnitVectors(UP, normal);
};
