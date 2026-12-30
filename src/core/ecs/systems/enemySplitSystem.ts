import type { World } from "koota";

import { getGameplayRandom } from "../gameplayRandom";
import { enemyActions } from "../actions/enemyActions";
import { GameConfigEnemyTypes } from "../traits/gameConfig";
import { splitRequest, type SplitRequestData } from "../traits/split";
import type { Enemy, HitFlashConfig } from "../../types/game";

/** Children keep the parent's speed but are visibly weaker: less HP, smaller. */
const CHILD_HEALTH_FRACTION = 0.3;
const CHILD_SIZE_FRACTION = 0.6;
const CHILD_HEALTH_LOSS = 1;

/** Each child is nudged along the path (random, bounded) so the shrapnel
 * scatters instead of stacking at the death point. */
const CHILD_PATH_JITTER = 0.06;

// isAtPathEnd treats progress >= 0.99 as reaching the end, so children are
// kept a little short of the exit to avoid damaging the base.
const CHILD_PATH_END_CLAMP = 0.98;

const clampChildProgress = (value: number) =>
  Math.min(CHILD_PATH_END_CLAMP, Math.max(0, value));

/** Spawn one death-child: weaker, zero-reward, no `split` config (bounds the
 * swarm to one generation). */
const buildSplitChild = (
  id: number,
  request: SplitRequestData,
  enemyTypes: Record<
    string,
    { name: string; hitFlash?: HitFlashConfig }
  > | null,
  random: () => number
): Enemy => {
  const config = enemyTypes?.[request.type];
  const name = config?.name ?? request.type;

  const health = Math.max(
    1,
    Math.round(request.health * CHILD_HEALTH_FRACTION)
  );
  const size = request.size * CHILD_SIZE_FRACTION;
  const pathProgress = clampChildProgress(
    request.pathProgress + (random() * 2 - 1) * CHILD_PATH_JITTER
  );

  return {
    id,
    type: request.type,
    name,
    health,
    maxHealth: health,
    speed: request.speed,
    reward: 0,
    color: request.color,
    size,
    healthLoss: CHILD_HEALTH_LOSS,
    pathProgress,
    pathIndex: request.pathIndex,
    x: request.x,
    z: request.z,
    upgrades: [],
    // The `split` config is deliberately not carried, so a child can never
    // split again.
    hitFlash: config?.hitFlash,
  };
};

/** Consumes pending `splitRequest` entities: spawns children and destroys the
 * request. Mirrors `runApplyEffectSystem`. */
export const runEnemySplitSystem = (
  world: World,
  getNextEnemyId: () => number
): void => {
  const pending = world.query(splitRequest);
  if (pending.length === 0) return;

  const random = getGameplayRandom(world);
  const actions = enemyActions(world);
  // The enemy catalog is published on the world.
  const enemyTypes = world.get(GameConfigEnemyTypes) ?? null;
  for (const entity of pending) {
    const request = entity.get(splitRequest);
    if (request) {
      const count = randomIntInRange(
        request.minChildren,
        request.maxChildren,
        random
      );
      for (let i = 0; i < count; i += 1) {
        actions.spawnEnemy(
          buildSplitChild(getNextEnemyId(), request, enemyTypes, random)
        );
      }
    }
    entity.destroy();
  }
};

/** Inclusive random integer; `min > max` is normalized. */
const randomIntInRange = (
  min: number,
  max: number,
  random: () => number
): number => {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return low + Math.floor(random() * (high - low + 1));
};
