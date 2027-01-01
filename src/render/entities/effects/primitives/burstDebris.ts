import { Color, Euler, Quaternion, Vector3 } from "three";

import { getPlanetSphereMeshPositionY } from "../../../../game/level/planetSurfaceMapping";
import type { BurstKind } from "./burstSilhouettes";
import type { createBurstParticleBatch } from "./burstParticleBatch";

const HULL_COLOR = new Color("#74838b");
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
  variation: number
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
      if (kind === "death") {
        const spark = i % 3 === 1;
        const speed = spark ? 1.24 : reach;
        radial = 0.1 + speed * p;
        height = Math.max(
          -0.085,
          0.22 + (spark ? 0.84 : 1.22) * p - 1.43 * p * p
        );
        scale
          .set(
            spark ? 0.062 : 0.078,
            spark ? 0.016 : 0.041,
            spark ? 0.022 : 0.074
          )
          .multiplyScalar(size);
        color
          .copy(tint)
          .lerp(spark ? HOT_COLOR : HULL_COLOR, spark ? 0.66 : 0.83);
        euler.set(p * (4.9 + size), angle + p * 4.5, p * 3.75);
        alpha = (spark ? 0.92 : 1) * Math.min(1, p * 17 + 0.3) * (1 - p * p);
      } else if (kind === "spawn") {
        radial = (0.53 + 0.22 * reach) * (1 - 0.85 * p);
        height = 0.04 + (0.65 + 0.25 * reach) * p;
        scale.set(0.012, 0.044 + size * 0.036, 0.012);
        color.copy(tint).lerp(HOT_COLOR, 0.19);
        euler.set(-z * 0.43, 0, x * 0.43);
        alpha = Math.min(1, p * 12 + 0.2) * (1 - p) ** 1.1;
      } else if (kind === "sale") {
        radial = (0.49 + 0.08 * reach) * (1 - p) ** 2;
        height = 0.045 + (0.79 + 0.65 * reach) * p * p;
        scale.set(0.018, 0.036 + 0.054 * p, 0.019).multiplyScalar(size);
        color.copy(tint).lerp(HOT_COLOR, 0.28);
        euler.set(0, angle, 0);
        alpha = Math.min(1, p * 7 + 0.15) * (1 - p * p);
      } else {
        radial = 0.63 + 0.7 * reach * p;
        height = 0.6 + delay * 2 + p * 0.39 - p * p * 1.16;
        scale.set(0.02, 0.063, 0.019).multiplyScalar(size);
        color.copy(tint).lerp(HOT_COLOR, 0.41);
        euler.set(z * (0.22 + p), angle, -x * (0.22 + p));
        alpha = 0.93 * (1 - p * p);
      }
      point
        .set(x * radial, height, z * radial)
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
