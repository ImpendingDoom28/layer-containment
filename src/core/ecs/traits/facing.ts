import { trait, type TraitRecord } from "koota";

/**
 * Generic hot facing direction (SoA): a unit vector in the flat x/z plane,
 * written per frame by the owning system. No React hook should subscribe (reads
 * are imperative via `entity.get` inside useFrame). Default +x is the fallback
 * for degenerate paths.
 */
export const FacingDirection = trait({ x: 1, z: 0 });

export type FacingDirectionData = TraitRecord<typeof FacingDirection>;

export const createDefaultFacingDirection = (): FacingDirectionData => ({
  x: 1,
  z: 0,
});
