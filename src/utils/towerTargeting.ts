import type { Enemy, TowerTargeting } from "../core/types/game";
import { distance2D } from "./mathUtils";

export const TARGETING_STRATEGIES: readonly TowerTargeting[] = [
  "nearest",
  "furthest",
  "lowest",
  "highest",
  "focused",
];

export type TargetingParams = {
  /** The tower's ground-plane position. */
  x: number;
  z: number;
  range: number;
  /** Artillery dead-zone: enemies closer than this are not targetable. */
  minRange?: number;
  /** Focused: the enemy the tower last fired at. */
  lastTargetId?: number;
};

/**
 * Pick the enemy by targeting strategy. "focused" keeps shooting the last fired
 * enemy while it stays shootable; otherwise falls back to the nearest.
 */
export const pickTowerTarget = (
  enemies: readonly Enemy[],
  strategy: TowerTargeting,
  params: TargetingParams,
  isVisible: (enemy: Enemy) => boolean
): Enemy | null => {
  const candidates: Enemy[] = [];
  for (const enemy of enemies) {
    if (enemy.health <= 0) continue;
    const dist = distance2D(params.x, params.z, enemy.x, enemy.z);
    if (dist > params.range) continue;
    // Artillery dead-zone: the rocket needs room to arc.
    if (params.minRange !== undefined && dist < params.minRange) continue;
    if (!isVisible(enemy)) continue;
    candidates.push(enemy);
  }
  if (candidates.length === 0) return null;

  switch (strategy) {
    case "furthest": {
      let best: Enemy | null = null;
      let maxDistance = -1;
      for (const enemy of candidates) {
        const dist = distance2D(params.x, params.z, enemy.x, enemy.z);
        if (dist > maxDistance) {
          maxDistance = dist;
          best = enemy;
        }
      }
      return best;
    }
    case "lowest": {
      let best = candidates[0];
      for (const enemy of candidates) {
        if (enemy.health < best.health) best = enemy;
      }
      return best;
    }
    case "highest": {
      let best = candidates[0];
      for (const enemy of candidates) {
        if (enemy.health > best.health) best = enemy;
      }
      return best;
    }
    case "focused": {
      if (params.lastTargetId !== undefined) {
        const focused = candidates.find((e) => e.id === params.lastTargetId);
        if (focused) return focused;
      }
      return pickNearestEnemy(candidates, params.x, params.z);
    }
    case "nearest":
    default:
      return pickNearestEnemy(candidates, params.x, params.z);
  }
};

const pickNearestEnemy = (
  enemies: readonly Enemy[],
  x: number,
  z: number
): Enemy | null => {
  let best: Enemy | null = null;
  let minDistance = Infinity;
  for (const enemy of enemies) {
    const dist = distance2D(x, z, enemy.x, enemy.z);
    if (dist < minDistance) {
      minDistance = dist;
      best = enemy;
    }
  }
  return best;
};

/**
 * Whether a cached target is no longer shootable; towers re-pick only when it
 * flips.
 */
export const isTargetStale = (
  target: Enemy | null,
  x: number,
  z: number,
  range: number,
  minRange: number | undefined,
  isVisible: (enemy: Enemy) => boolean
): boolean => {
  if (target === null || target.health <= 0) return true;
  const dist = distance2D(x, z, target.x, target.z);
  return (
    dist > range ||
    (minRange !== undefined && dist < minRange) ||
    !isVisible(target)
  );
};
