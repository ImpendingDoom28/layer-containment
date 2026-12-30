import { type World } from "koota";
import { Vector3 } from "three";

import { findEnemiesInRange } from "../../../utils/mathUtils";
import { getPositionAlongMultiplePaths } from "../../../utils/pathUtils";
import { flatCombatPointToWorldPosition } from "../../../utils/planetSurfaceMapping";
import type { Enemy, PathWaypoint } from "../../types/game";
import { enemyActions } from "../actions/enemyActions";
import {
  projectileExplosionReceipt,
  projectileHitReceipt,
} from "../traits/event";
import { type ProjectileStateData } from "../traits/projectile";

export type ProjectileSystemContext = {
  world: World;
  delta: number;
  currentTime: number;
  /** True while movement resolves (not paused); hits defer while false. */
  canHit: boolean;
  enemiesById: Map<number, Enemy>;
  planetRadius: number;
  pathWaypoints: PathWaypoint[][];
  hitThreshold: number;
  beamDuration: number;
  toRemove: number[];
};

/** Enemy strike point: flat position lifted along the planet normal by path height + size. */
export const enemyStrikeWorld = (
  enemy: Enemy,
  ctx: ProjectileSystemContext,
  out: Vector3
): Vector3 => {
  const pathPos = getPositionAlongMultiplePaths(
    ctx.pathWaypoints,
    enemy.pathIndex,
    enemy.pathProgress
  );
  return flatCombatPointToWorldPosition(
    enemy.x,
    enemy.z,
    pathPos.y + enemy.size,
    ctx.planetRadius,
    out
  );
};

export const applyHit = (
  projectile: ProjectileStateData,
  targetEnemy: Enemy,
  ctx: ProjectileSystemContext
): void => {
  const { world } = ctx;
  const actions = enemyActions(world);
  const source = { towerType: projectile.towerType };

  if (
    (projectile.projectileType === "aoe" ||
      projectile.projectileType === "rocket") &&
    projectile.aoeRadius
  ) {
    // Allocated lazily: only AoE/rocket need the full snapshot array.
    const enemies = ctx.enemiesById.size
      ? Array.from(ctx.enemiesById.values())
      : [];
    const enemiesInRange = findEnemiesInRange(
      enemies,
      targetEnemy.x,
      targetEnemy.z,
      projectile.aoeRadius
    );
    enemiesInRange.forEach((enemy) => {
      actions.damageEnemy(enemy.id, projectile.damage, source);
    });
  } else {
    actions.damageEnemy(targetEnemy.id, projectile.damage, source);

    if (
      projectile.projectileType === "single" &&
      projectile.towerType === "slow" &&
      projectile.slowAmount &&
      projectile.slowDuration
    ) {
      actions.slowEnemy(
        targetEnemy.id,
        projectile.slowAmount,
        projectile.slowDuration,
        ctx.currentTime
      );
    }
  }

  // The sink emits `PROJECTILE_HIT` from this; the rocket impact FX sizes/tints
  // the blast ring from `aoeRadius` and `color`.
  world.spawn(
    projectileHitReceipt({
      projectileId: projectile.id,
      enemyId: targetEnemy.id,
      projectileType: projectile.projectileType,
      towerType: projectile.towerType,
      aoeRadius: projectile.aoeRadius,
      color: projectile.color,
      worldPosition: {
        x: targetEnemy.x,
        y: targetEnemy.size / 2,
        z: targetEnemy.z,
      },
    })
  );
  if (
    (projectile.projectileType === "aoe" ||
      projectile.projectileType === "rocket") &&
    projectile.aoeRadius
  ) {
    // The detonation itself (not the triggering hit); the micro camera punch kicks toward the blast.
    world.spawn(
      projectileExplosionReceipt({
        projectileId: projectile.id,
        towerType: projectile.towerType,
        worldPosition: {
          x: targetEnemy.x,
          y: 0,
          z: targetEnemy.z,
        },
      })
    );
  }
};
