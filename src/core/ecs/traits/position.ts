import { trait, type TraitRecord } from "koota";

/**
 * Generic hot world position (SoA), shared by movement systems, render
 * components and spatial queries. Written per frame; no React hook subscribes.
 */
export const Position = trait({ x: 0, y: 0, z: 0 });

export type PositionData = TraitRecord<typeof Position>;

export const createDefaultPosition = (): PositionData => ({
  x: 0,
  y: 0,
  z: 0,
});
