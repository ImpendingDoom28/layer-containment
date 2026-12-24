import type { Object3D } from "three";

// Placement drop tuning, expressed in the drop group's local space (the
// surface-normal frame) so it works on the curved planet surface.
const DROP_HEIGHT_FACTOR = 3.5;
// Short, so the deploy reads as a snap.
export const DROP_DURATION = 0.3;
// Impact: compresses as the mass settles, then returns to rest.
const IMPACT_DURATION = 0.3;
// Compression depth as a fraction of the body's height.
const IMPACT_SQUASH_DEPTH = 0.2;

const TOTAL_DURATION = DROP_DURATION + IMPACT_DURATION;

const REST_Y = 0;
const REST_SCALE_Y = 1;

const easeInQuad = (p: number): number => p * p;

// `sin(pi * p)` is 0 at both ends; a smoothstep keeps the motion flat at the
// extremes so the mass sits down rather than snapping through the dip.
const impactScaleY = (p: number): number => {
  const s = Math.sin(Math.PI * p);
  const eased = s * s * (3 - 2 * s);
  return REST_SCALE_Y - IMPACT_SQUASH_DEPTH * eased;
};

/** Drop height: a fixed multiple of the base radius. */
export const getPlacementDropHeight = (baseRadius: number): number =>
  baseRadius * DROP_HEIGHT_FACTOR;

export type TowerPlacementRig = {
  /** The group (local +Y = surface normal). */
  group: Object3D;
  /** Drop height in local units. */
  dropHeight: number;
  /** Sim time the drop started; `null` until the first frame. */
  startAt: number | null;
  done: boolean;
};

/** The group is left at rest until the first update stamps the start time. */
export const createTowerPlacementRig = (
  group: Object3D,
  dropHeight: number
): TowerPlacementRig => ({
  group,
  dropHeight,
  startAt: null,
  done: false,
});

/**
 * Advances the drop to `simTime`. `reducedMotion` snaps to the landed pose.
 * Returns `true` exactly on the frame the drop settles.
 */
export const updateTowerPlacementRig = (
  rig: TowerPlacementRig,
  simTime: number,
  reducedMotion: boolean
): boolean => {
  if (rig.done) return false;

  if (reducedMotion) {
    rig.group.position.y = REST_Y;
    rig.group.scale.y = REST_SCALE_Y;
    rig.done = true;
    return true;
  }

  if (rig.startAt === null) rig.startAt = simTime;
  const elapsed = simTime - rig.startAt;

  if (elapsed < DROP_DURATION) {
    const p = Math.min(elapsed / DROP_DURATION, 1);
    rig.group.position.y = (1 - easeInQuad(p)) * rig.dropHeight;
    rig.group.scale.y = REST_SCALE_Y;
    return false;
  }

  const ip = Math.min((elapsed - DROP_DURATION) / IMPACT_DURATION, 1);
  rig.group.position.y = REST_Y;
  rig.group.scale.y = ip >= 1 ? REST_SCALE_Y : impactScaleY(ip);

  if (elapsed >= TOTAL_DURATION) {
    rig.done = true;
    return true;
  }
  return false;
};
