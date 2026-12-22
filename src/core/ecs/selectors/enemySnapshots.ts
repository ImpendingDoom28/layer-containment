import { cacheQuery, type World } from "koota";

import type { Enemy } from "../../types/game";
import {
  EnemyMotion,
  EnemyState,
  IsEnemy,
  type EnemyStateData,
  type EnemyMotionData,
  toEnemySnapshot,
} from "../traits/enemy";
import { Position, type PositionData } from "../traits/position";
import { createWorldRegistry } from "../../../utils/worldRegistry";

type EnemyRow = [EnemyStateData, EnemyMotionData, PositionData];

// Cached at module scope: the refresh and snapshot reads run every frame.
const enemyQuery = cacheQuery(IsEnemy, EnemyState, EnemyMotion, Position);

const copyEnemyFromRow = (
  enemy: Enemy,
  [state, motion, position]: EnemyRow
): void => {
  // Re-copy every field in place: a restart that reuses an enemy id never
  // serves stale values from the previous run.
  enemy.name = state.name;
  enemy.type = state.type;
  enemy.health = state.health;
  enemy.maxHealth = state.maxHealth;
  enemy.speed = state.speed;
  enemy.reward = state.reward;
  enemy.color = state.color;
  enemy.size = state.size;
  enemy.healthLoss = state.healthLoss;
  enemy.description = state.description;
  enemy.pathProgress = motion.pathProgress;
  enemy.pathIndex = state.pathIndex;
  enemy.x = position.x;
  enemy.z = position.z;
  enemy.upgrades = state.upgrades;
  enemy.upgradeStacks = state.upgradeStacks;
  enemy.regenFlat = state.regenFlat;
  enemy.slowResistance = state.slowResistance;
  enemy.dodgeChance = state.dodgeChance;
  enemy.nextHealPulseAt = state.nextHealPulseAt;
  enemy.healPulse = state.healPulse;
  enemy.split = state.split;
  // Optional fields are cleared when the replacement has none (reused id).
  enemy.corrupterAura = state.corrupterAura;
  enemy.speedRamp = state.speedRamp;
  enemy.model = state.model;
  // Same clearing for the hit-flash tuning.
  enemy.hitFlash = state.hitFlash;
};

const enemyRegistry = createWorldRegistry<number, Enemy, EnemyRow>({
  query: (world) => world.query(enemyQuery),
  key: ([state]) => state.id,
  create: ([state, motion, position]) =>
    toEnemySnapshot(state, motion, position),
  update: copyEnemyFromRow,
});

export const getEnemySnapshots = (world: World): Enemy[] => {
  const enemies: Enemy[] = [];
  world.query(enemyQuery).readEach(([state, motion, position]) => {
    enemies.push(toEnemySnapshot(state, motion, position));
  });
  return enemies;
};

export const getEnemiesById = (world: World): Map<number, Enemy> => {
  const byId = new Map<number, Enemy>();
  world.query(enemyQuery).readEach(([state, motion, position]) => {
    const enemy = toEnemySnapshot(state, motion, position);
    byId.set(enemy.id, enemy);
  });
  return byId;
};

export const getLivingEnemySnapshots = (world: World): Enemy[] =>
  getEnemySnapshots(world).filter((enemy) => enemy.health > 0);

/**
 * Pooled enemy registry: one `Enemy` per live entity, re-copied in place each
 * frame (hot consumers allocate nothing in steady state). Consumers must use
 * it within a single system pass (values are live references). One registry
 * per `World`, so two worlds sharing ids cannot clobber each other.
 */
export const refreshEnemyRegistry = (world: World): Map<number, Enemy> =>
  enemyRegistry.refresh(world);

// Reused across frames; consume within the caller's system pass.
export const getLivingEnemyList = (world: World): Enemy[] =>
  enemyRegistry.collect(world, (enemy) => enemy.health > 0);
