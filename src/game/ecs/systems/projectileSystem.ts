import { cacheQuery, type World } from "koota";

import { projectileActions } from "../actions/projectileActions";
import { refreshEnemyRegistry } from "../selectors/enemySnapshots";
import { getLevel } from "../selectors/level";
import {
  IsProjectile,
  ProjectileState,
  type ProjectileStateData,
} from "../traits/projectile";
import { applyHit, type ProjectileSystemContext } from "./projectileHit";
import { stepChain, tryContinueChainBoltAfterHit } from "./chainBolt";
import { stepRocket, stepLinear, stepBeam } from "./projectileMotion";

// Cached at module scope to skip the per-call query hashing; exported so the view layer reuses the same ref.
export const projectileQuery = cacheQuery(IsProjectile, ProjectileState);

/** Steps every in-flight projectile and settles its hit; the visual side (pools, trails, chain arc) is the view layer's job. */
export type ProjectileSystemConfig = {
  /** World distance at which a projectile counts as reaching its target. */
  hitThreshold: number;
  /** Seconds the instant beam line is displayed before vanishing. */
  beamDuration: number;
};

const stepProjectile = (
  projectile: ProjectileStateData,
  ctx: ProjectileSystemContext
): void => {
  const { enemiesById, canHit } = ctx;

  // Pending hit (crossed the threshold while paused): held at its strike point —
  // no movement or range expiry — until hits are live again.
  if (projectile.pendingHit) {
    const pendingTarget = enemiesById.get(projectile.targetId);
    if (!pendingTarget || pendingTarget.health <= 0) {
      ctx.toRemove.push(projectile.id);
      return;
    }
    if (!canHit) return;

    applyHit(projectile, pendingTarget, ctx);

    if (
      projectile.projectileType === "chain" &&
      tryContinueChainBoltAfterHit(projectile, pendingTarget, ctx)
    ) {
      projectile.pendingHit = false;
      return;
    }

    if (projectile.projectileType === "chain") {
      // Final strike settled while paused: hold the end flash before vanishing.
      projectile.pendingHit = false;
      projectile.finalFlash = true;
      return;
    }

    ctx.toRemove.push(projectile.id);
    return;
  }

  switch (projectile.projectileType) {
    case "chain":
      return stepChain(projectile, ctx);
    case "rocket":
      return stepRocket(projectile, ctx);
    default:
      return stepLinear(projectile, ctx);
  }
};
/** Steps every projectile: reads level statics and the enemy registry, writes projectile state, raises hit/explosion receipts. The view layer never steps them. */
export const runProjectiles = (
  world: World,
  frame: {
    deltaSeconds: number;
    simulationTimeSeconds: number;
    canResolveGameplay: boolean;
  },
  config: ProjectileSystemConfig
): void => {
  const level = getLevel(world);
  if (!level) return;

  const toRemove: number[] = [];
  const ctx: ProjectileSystemContext = {
    world,
    delta: frame.deltaSeconds,
    currentTime: frame.simulationTimeSeconds,
    canHit: frame.canResolveGameplay,
    enemiesById: refreshEnemyRegistry(world),
    planetRadius: level.radius,
    pathWaypoints: level.pathWaypoints,
    hitThreshold: config.hitThreshold,
    beamDuration: config.beamDuration,
    toRemove,
  };

  const actions = projectileActions(world);
  world.query(projectileQuery).updateEach(([state]) => {
    if (state.projectileType === "beam") {
      stepBeam(state, ctx);
    } else {
      stepProjectile(state, ctx);
    }
  });

  // Removals drained in one sweep per frame.
  for (const id of toRemove) {
    actions.removeProjectile(id);
  }
  toRemove.length = 0;
};
