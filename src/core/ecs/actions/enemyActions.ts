import { createActions, type Entity, type World } from "koota";

import { useAlmanacStore } from "../../stores/useAlmanacStore";
import { runMoneyActions } from "./moneyActions";
import { getLevel } from "../selectors/level";
import type { Enemy, TowerType } from "../../types/game";
import {
  enemyDodgedReceipt,
  enemyKilledReceipt,
  enemyReachedEndReceipt,
} from "../traits/event";
import { getPathDirection } from "../../../utils/pathUtils";
import {
  IsStats,
  damageDealtRequest,
  moneyEarnedRequest,
} from "../traits/stats";
import {
  EnemyMotion,
  EnemyState,
  IsEnemy,
  requestEnemyDeath,
  toEnemySnapshot,
  type EnemyMotionData,
  type EnemyStateData,
} from "../traits/enemy";
import { IsRun, RunStatus } from "../traits/gameRun";
import { Position, type PositionData } from "../traits/position";
import { FacingDirection } from "../traits/facing";
import {
  EnemyLocomotion,
  type EnemyLocomotionData,
} from "../traits/locomotion";
import {
  ENEMY_LOCOMOTION,
  getLocomotionPhase,
} from "../../../constants/enemyLocomotion";
import { splitRequest } from "../traits/split";
import { isBase } from "../traits/base";
import { damageRequest } from "../traits/damage";
import { slowRequest } from "../traits/slow";
import { EnemyPhase } from "../traits/phase";
import { EnemyRegeneration } from "../traits/regeneration";
import { SpeedRamp } from "../traits/speedRamp";

/** Enemy id → entity registry; internal to the enemy domain. */
const enemyEntitiesById = new Map<number, Entity>();

/**
 * Fields that may be mutated on a *live* enemy through `updateEnemy`.
 *
 * The `Enemy` render component snapshots the cold visual fields (color, size,
 * upgrades, healPulse, maxHealth, ...) once at mount and updates health
 * imperatively per frame. If a caller could pass those visual fields here,
 * the stored trait would change while the renderer kept the mount-time copy —
 * a stale render. So the update API is restricted to the fields the renderer
 * is already correct about: runtime health, the heal-pulse clock, and the hot
 * position/progress values the movement system owns.
 */
export type EnemyRuntimeUpdates = Partial<
  Pick<Enemy, "health" | "nextHealPulseAt" | "x" | "z" | "pathProgress">
>;

const enemyToState = (enemyData: Enemy): EnemyStateData => ({
  id: enemyData.id,
  type: enemyData.type,
  name: enemyData.name,
  health: enemyData.health,
  maxHealth: enemyData.maxHealth,
  speed: enemyData.speed,
  reward: enemyData.reward,
  color: enemyData.color,
  size: enemyData.size,
  healthLoss: enemyData.healthLoss,
  description: enemyData.description,
  pathIndex: enemyData.pathIndex,
  upgrades: [...enemyData.upgrades],
  upgradeStacks: enemyData.upgradeStacks
    ? enemyData.upgradeStacks.map((stack) => ({ ...stack }))
    : undefined,
  regenPercent: enemyData.regenPercent,
  regenInterval: enemyData.regenInterval,
  regenFlat: enemyData.regenFlat,
  slowResistance: enemyData.slowResistance,
  dodgeChance: enemyData.dodgeChance,
  nextHealPulseAt: enemyData.nextHealPulseAt,
  healPulse: enemyData.healPulse,
  split: enemyData.split,
  phase: enemyData.phase,
  corrupterAura: enemyData.corrupterAura,
  speedRamp: enemyData.speedRamp,
  model: enemyData.model,
  hitFlash: enemyData.hitFlash,
});

const enemyToMotion = (enemyData: Enemy): EnemyMotionData => ({
  pathProgress: enemyData.pathProgress,
  hasReachedEnd: false,
  speedRampDistance: 0,
});

const enemyToFacing = (
  world: World,
  enemyData: Enemy
): { x: number; z: number } => {
  // Face the direction of travel at the spawn point so every enemy — whatever
  // its type — spawns looking down the path. The level's waypoint array is
  // read from the `IsLevel` entity (the simulation no longer reads the level
  // store); the movement system refreshes this as the enemy turns corners.
  const level = getLevel(world);
  const path = level?.pathWaypoints[enemyData.pathIndex] ?? [];
  return getPathDirection(path, enemyData.pathProgress);
};

const enemyToPosition = (enemyData: Enemy): PositionData => ({
  x: enemyData.x,
  y: 0,
  z: enemyData.z,
});

/**
 * Resolves the type's animation recipe (`ENEMY_LOCOMOTION`) onto the entity:
 * the bob amplitude ratio becomes world units now that the size is known,
 * and the phase is seeded by the enemy id so a wave never animates in sync.
 */
const enemyToLocomotion = (enemyData: Enemy): EnemyLocomotionData => {
  const spec = ENEMY_LOCOMOTION[enemyData.type];
  return {
    phase: getLocomotionPhase(enemyData.id),
    bobAmplitude: spec.bobAmplitudeRatio * enemyData.size,
    bobFrequency: spec.bobFrequency,
    breathAmplitude: spec.breathAmplitude,
    breathFrequency: spec.breathFrequency,
    walkAmplitude: spec.walkAmplitude,
    walkFrequency: spec.walkFrequency,
    deathPreburstSeconds: spec.deathPreburstSeconds,
  };
};

/**
 * Settle a kill: reward, kill count, and the `ENEMY_KILLED` receipt (the event
 * sink emits it for the view). Private to the enemy domain. The menu's
 * ambient kills must not count toward the run's stats.
 */
const handleEnemyDeath = (world: World, enemy: Enemy): void => {
  runMoneyActions(world).addMoney(enemy.reward);
  // Guarded so the main menu (no stats entity) collects nothing: the kill
  // total is derived from the stats entity's per-tower-type breakdown, so no
  // separate counter is kept.
  if (world.queryFirst(IsStats)) {
    world.spawn(moneyEarnedRequest({ amount: enemy.reward }));
  }
  world.spawn(
    enemyKilledReceipt({
      enemyId: enemy.id,
      enemyType: enemy.type,
      reward: enemy.reward,
      size: enemy.size,
      color: enemy.color,
      worldPosition: {
        x: enemy.x,
        y: enemy.size / 2,
        z: enemy.z,
      },
    })
  );
};

export const enemyActions = createActions((world) => ({
  /**
   * Alive-enemy count without building snapshot objects. The wave system
   * checks "is the field clear" up to three times per frame; counting the hot
   * trait fields directly is far cheaper than allocating one `Enemy` per
   * entity. Read-only query, grouped with the enemy actions.
   */
  getLivingEnemyCount: (): number => {
    let count = 0;
    world
      .query(IsEnemy, EnemyState, EnemyMotion, Position)
      .readEach(([state]) => {
        if (state.health > 0) count += 1;
      });
    return count;
  },

  /**
   * Enemies still on the field: alive enemies plus deaths not yet settled
   * (`requestEnemyDeath`) plus splitter deaths not yet split (`splitRequest`).
   *
   * `getLivingEnemyCount` (health > 0) goes to zero the frame a tower lands
   * the killing blow — before the death system settles the kill and the split
   * system spawns the children. Counting the pending requests too means the
   * wave system only sees "the field is cleared up" once every death,
   * including a splitter's children, has actually resolved. Read-only, cheap.
   */
  getRemainingEnemyCount: (): number => {
    let count = 0;
    world
      .query(IsEnemy, EnemyState, EnemyMotion, Position)
      .readEach(([state]) => {
        if (state.health > 0) count += 1;
      });
    world.query(IsEnemy, requestEnemyDeath).readEach(() => {
      count += 1;
    });
    world.query(splitRequest).readEach(() => {
      count += 1;
    });
    return count;
  },

  spawnEnemy: (enemyData: Enemy): Entity => {
    const existingEntity = enemyEntitiesById.get(enemyData.id);
    if (existingEntity) {
      // Re-spawn: the replacement is a clean entity — any slow on the old
      // entity does not carry over.
      existingEntity.destroy();
    }

    const entity = world.spawn(
      IsEnemy,
      EnemyState,
      EnemyMotion,
      Position,
      FacingDirection
    );
    entity.set(EnemyState, enemyToState(enemyData));
    entity.set(EnemyMotion, enemyToMotion(enemyData));
    entity.set(Position, enemyToPosition(enemyData));
    entity.set(FacingDirection, enemyToFacing(world, enemyData));
    entity.add(EnemyLocomotion(enemyToLocomotion(enemyData)));
    // Only enemies whose config defines a `phase` carry the cycle (and the
    // invulnerability gate on it); the PhaseSystem baselines the timestamp on
    // its first pass, so the trait here is just the "has the behavior" marker.
    if (enemyData.phase) {
      entity.add(EnemyPhase);
    }
    // Same for the regenerating tick state: only enemies whose config defines
    // a `regeneration` carry it (the EnemyRegenerationSystem baselines the
    // timestamp on its first pass, so the trait is the "has the behavior"
    // marker); the heal fraction, tick period and flat rate stay on the cold
    // `EnemyState`. The trait is added when either heal source is present —
    // the percent pulse or the flat HP/s rate.
    const hasPercentPulse =
      enemyData.regenPercent !== undefined &&
      enemyData.regenPercent > 0 &&
      enemyData.regenInterval !== undefined &&
      enemyData.regenInterval > 0;
    const hasFlatRate =
      enemyData.regenFlat !== undefined && enemyData.regenFlat > 0;
    if (hasPercentPulse || hasFlatRate) {
      entity.add(EnemyRegeneration);
    }
    // Same for the speed ramp: only enemies whose config defines one carry
    // the ability (the SpeedRampSystem advances it; the movement system
    // applies the permanent tier).
    if (enemyData.speedRamp) {
      entity.add(
        SpeedRamp({
          config: enemyData.speedRamp,
          steps: 0,
        })
      );
    }

    enemyEntitiesById.set(enemyData.id, entity);

    // The run's live status (the `IsRun` entity's `RunStatus`) is the
    // simulation's source of truth for the almanac discovery gate: a run in
    // progress discovers the enemy type. The store's `gameStatus` is the view
    // layer's mirror and the simulation never reads it.
    if ((world.queryFirst(IsRun)?.get(RunStatus) ?? "menu") === "playing") {
      useAlmanacStore.getState().discoverEnemy(enemyData.type);
    }

    return entity;
  },

  updateEnemy: (enemyId: number, updates: EnemyRuntimeUpdates): boolean => {
    const entity = enemyEntitiesById.get(enemyId);
    if (!entity) return false;

    const state = entity.get(EnemyState);
    if (!state) return false;

    const motion = entity.get(EnemyMotion);
    if (!motion) return false;

    const position = entity.get(Position);
    if (!position) return false;

    const updateKeys = Object.keys(updates) as Array<keyof EnemyRuntimeUpdates>;
    if (updateKeys.length === 0) return false;

    const currentFor = (key: keyof EnemyRuntimeUpdates) => {
      if (key === "x" || key === "z") return position[key];
      if (key === "pathProgress") return motion.pathProgress;
      if (key === "health") return state.health;
      return state.nextHealPulseAt;
    };

    const hasChanges = updateKeys.some(
      (key) => currentFor(key) !== updates[key]
    );
    if (!hasChanges) return false;

    // Mirrors the original single-trait `{ ...current, ...updates }`
    // spread exactly, then mirrors the hot keys onto the hot records
    // (pathProgress on EnemyMotion, x/z on the generic Position).
    const nextState = { ...state, ...updates } as EnemyStateData;
    const nextMotion: EnemyMotionData = { ...motion };
    const nextPosition: PositionData = { ...position };

    for (const key of updateKeys) {
      if (key === "x" || key === "z") {
        nextPosition[key] = updates[key] as number;
      } else if (key === "pathProgress") {
        nextMotion.pathProgress = updates[key] as number;
      }
    }

    if (nextState.health <= 0) {
      // Death is not settled here: clamp health and raise the request,
      // letting the EnemyDeathSystem own the kill.
      entity.set(EnemyState, { ...nextState, health: 0 });
      entity.set(EnemyMotion, nextMotion);
      entity.set(Position, nextPosition);
      if (!entity.has(requestEnemyDeath)) {
        entity.add(requestEnemyDeath);
      }
      return true;
    }

    entity.set(EnemyState, nextState);
    entity.set(EnemyMotion, nextMotion);
    entity.set(Position, nextPosition);
    return true;
  },

  removeEnemy: (enemyId: number, reachedEnd = false): boolean => {
    const entity = enemyEntitiesById.get(enemyId);
    if (!entity) return false;

    const state = entity.get(EnemyState);
    if (!state) return false;

    const motion = entity.get(EnemyMotion);
    if (!motion) return false;

    const position = entity.get(Position);
    if (!position) return false;

    const enemy = toEnemySnapshot(state, motion, position);

    if (reachedEnd) {
      // Raise the damage as an ECS request (consumed by the ApplyDamageSystem).
      // Same-frame requests merge so no damage is lost.
      const base = world.queryFirst(isBase);
      if (base) {
        const pending = base.get(damageRequest);
        if (pending) {
          base.set(damageRequest, {
            amount: pending.amount + enemy.healthLoss,
          });
        } else {
          base.add(damageRequest({ amount: enemy.healthLoss }));
        }
      }
      world.spawn(
        enemyReachedEndReceipt({
          enemyId,
          enemyType: enemy.type,
          worldPosition: {
            x: enemy.x,
            y: enemy.size / 2,
            z: enemy.z,
          },
        })
      );
    } else {
      handleEnemyDeath(world, enemy);
    }

    enemyEntitiesById.delete(enemyId);
    entity.destroy();
    return true;
  },

  /**
   * Settles one damage hit. With a `source`, also raises a per-hit stats
   * receipt (effective damage clamped at 0; `killed` on the final hit).
   * The optional source keeps the existing two-argument calls intact.
   *
   * Missing-out enemies roll their dodge chance first: a successful roll
   * cancels the whole hit (no health change, no stats receipt, no kill) and
   * raises ENEMY_DODGED so the view layer can show the dodge.
   */
  damageEnemy: (
    enemyId: number,
    damage: number,
    source?: { towerType: TowerType }
  ): boolean => {
    const entity = enemyEntitiesById.get(enemyId);
    if (!entity) return false;

    const enemy = entity.get(EnemyState);
    if (!enemy) return false;

    // A phased Phantom (EnemyPhase present only on phased-cycling enemies,
    // `isPhased` while in its invulnerable window) drops the whole hit: no
    // health change, no stats receipt, no kill, no dodge roll.
    const phase = entity.get(EnemyPhase);
    if (phase?.isPhased) return false;

    if (
      enemy.health > 0 &&
      enemy.dodgeChance &&
      Math.random() < enemy.dodgeChance
    ) {
      const position = entity.get(Position);
      if (position) {
        world.spawn(
          enemyDodgedReceipt({
            enemyId,
            enemyType: enemy.type,
            worldPosition: {
              x: position.x,
              y: enemy.size / 2,
              z: position.z,
            },
          })
        );
      }
      return false;
    }

    const newHealth = enemy.health - damage;

    // The entity stays alive (health 0) until EnemyDeathSystem settles the
    // kill, so further hits can land in that window. Credit the kill only on
    // the alive-to-dead transition and skip receipts for already-dead enemies
    // entirely (they deal no effective damage).
    if (source && enemy.health > 0 && world.queryFirst(IsStats)) {
      const effectiveDamage = Math.max(0, Math.min(damage, enemy.health));
      world.spawn(
        damageDealtRequest({
          towerType: source.towerType,
          enemyType: enemy.type,
          amount: effectiveDamage,
          killed: newHealth <= 0,
        })
      );
    }

    if (newHealth <= 0) {
      // Death is not settled here: clamp health and raise the request,
      // letting the EnemyDeathSystem own the kill.
      entity.set(EnemyState, { ...enemy, health: 0 });
      if (!entity.has(requestEnemyDeath)) {
        entity.add(requestEnemyDeath);
      }
      return true;
    }

    entity.set(EnemyState, { ...enemy, health: newHealth });
    return false;
  },

  slowEnemy: (
    enemyId: number,
    slowMultiplier: number,
    duration: number,
    currentTime: number
  ): void => {
    const entity = enemyEntitiesById.get(enemyId);
    if (!entity) return;

    const enemy = entity.get(EnemyState);
    if (!enemy) return;

    const resistance = enemy.slowResistance ?? 0;
    if (resistance >= 1) return;

    const effectiveSlowMultiplier = 1 - (1 - slowMultiplier) * (1 - resistance);
    const slowUntil = currentTime + duration * (1 - resistance);

    // Raise the request; the ApplySlowSystem owns the EnemyState write.
    // Same-frame requests merge so no hit is lost.
    const pending = entity.get(slowRequest);
    if (pending) {
      entity.set(slowRequest, {
        multiplier: effectiveSlowMultiplier,
        expiresAt: Math.max(pending.expiresAt, slowUntil),
      });
    } else {
      entity.add(
        slowRequest({
          multiplier: effectiveSlowMultiplier,
          expiresAt: slowUntil,
        })
      );
    }
  },

  clearAllEnemies: (): void => {
    for (const entity of enemyEntitiesById.values()) {
      entity.destroy();
    }
    enemyEntitiesById.clear();
  },
}));
