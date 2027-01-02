import { createActions, type Entity, type World } from "koota";

import { getGameplayRandom } from "../gameplayRandom";
import { runMoneyActions } from "./moneyActions";
import { getLevel } from "../selectors/level";
import type {
  Enemy,
  EnemyConfig,
  EnemyType,
  EnemyUpgradeId,
  TowerType,
} from "../../types/game";
import { getUpgradeStacks } from "../../mechanics/upgradeStacks";
import {
  getStackTierForEnemy,
  getTieredUpgradeEffect,
  getTotalRewardMultiplierFromStack,
  getUniqueUpgradeIdsInStackOrder,
} from "../../mechanics/enemyUpgradeTierEffects";
import {
  GameConfigEnemyTypes,
  GameConfigEnemyUpgrades,
} from "../traits/gameConfig";
import { IsLevel, PortalLastEnemyColor } from "../traits/level";
import { PathSwap } from "../traits/pathSwap";
import {
  enemyDiscoveredReceipt,
  enemyDodgedReceipt,
  enemyKilledReceipt,
  enemyReachedEndReceipt,
} from "../traits/event";
import { getPathDirection, getPositionAlongMultiplePaths } from "../../level/pathUtils";
import {
  IsStats,
  damageDealtRequest,
  moneyEarnedRequest,
} from "../traits/stats";
import {
  EnemyMotion,
  EnemyState,
  IsEnemy,
  IsBoss,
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
} from "../../constants/enemyLocomotion";
import { splitRequest } from "../traits/split";
import { isBase } from "../traits/base";
import { damageRequest } from "../traits/damage";
import { slowRequest } from "../traits/slow";
import { EnemyPhase } from "../traits/phase";
import { EnemyRegeneration } from "../traits/regeneration";
import { SpeedRamp } from "../traits/speedRamp";

/** Base-stat overrides for a spawn; the upgrade stack is still applied on top. */
type SpawnLevelEnemyOverrides = Partial<
  Pick<
    EnemyConfig,
    | "health"
    | "speed"
    | "size"
    | "healthLoss"
    | "reward"
    | "name"
    | "color"
    | "phase"
    | "speedRamp"
    | "model"
    | "hitFlash"
  >
> & {
  /** Tags the spawned entity with `IsBoss`. */
  isBoss?: boolean;
  /** Grants the `PathSwap` ability; absent = no path-swap. */
  pathSwap?: {
    swaps: { atProgress: number; targetPathIndex: number }[];
  };
};

/**
 * Fields mutable on a *live* enemy through `updateEnemy`. The renderer
 * snapshots cold visual fields (color, size, upgrades, ...) once at mount, so
 * allowing them here would cause a stale render — the API is restricted to the
 * fields the renderer is already correct about.
 */
type EnemyRuntimeUpdates = Partial<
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
  // Face the direction of travel at the spawn point; the level's waypoint
  // array is read from the `IsLevel` entity (the sim no longer reads the level
  // store). The movement system refreshes this as the enemy turns corners.
  const level = getLevel(world);
  const path = level?.pathWaypoints[enemyData.pathIndex] ?? [];
  return getPathDirection(path, enemyData.pathProgress);
};

const enemyToPosition = (enemyData: Enemy): PositionData => ({
  x: enemyData.x,
  y: 0,
  z: enemyData.z,
});

// Phase is seeded by enemy id so a wave never animates in sync.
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

// Private to the enemy domain. The menu's ambient kills must not count toward
// the run's stats.
const handleEnemyDeath = (world: World, enemy: Enemy): void => {
  runMoneyActions(world).addMoney(enemy.reward);
  // Guarded so the main menu (no stats entity) collects nothing.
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

export const enemyActions = createActions((world) => {
  const enemyEntitiesById = new Map<number, Entity>();
  const spawnEnemy = (enemyData: Enemy): Entity => {
    const existingEntity = enemyEntitiesById.get(enemyData.id);
    if (existingEntity) {
      // Re-spawn: any slow on the old entity does not carry over.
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
    // Only enemies whose config defines a `phase` carry the cycle; the trait
    // is the "has the behavior" marker.
    if (enemyData.phase) {
      entity.add(EnemyPhase);
    }
    // Same for regeneration: the trait is added when either heal source is
    // present — the percent rate or the flat HP/s rate.
    const hasFlatRate =
      enemyData.regenFlat !== undefined && enemyData.regenFlat > 0;
    if (hasFlatRate) {
      entity.add(EnemyRegeneration);
    }
    // Same for the speed ramp.
    if (enemyData.speedRamp) {
      entity.add(
        SpeedRamp({
          config: enemyData.speedRamp,
          steps: 0,
        })
      );
    }

    enemyEntitiesById.set(enemyData.id, entity);

    // The run's live status is the source of truth for the almanac discovery
    // gate; the spawn raises a receipt instead of writing the store (the
    // almanac is a persisted view-layer record).
    if ((world.queryFirst(IsRun)?.get(RunStatus) ?? "menu") === "playing") {
      world.spawn(enemyDiscoveredReceipt({ enemyType: enemyData.type }));
    }

    return entity;
  };

  const spawnLevelEnemy = (
    getNextEnemyId: () => number,
    enemyType: EnemyType,
    applyUpgrades: EnemyUpgradeId[] = [],
    forcedPathIndex?: number,
    overrides?: SpawnLevelEnemyOverrides,
    random = getGameplayRandom(world)
  ): Enemy | null => {
    // The level's paths and enemy config come from the world.
    const enemyTypes = world.get(GameConfigEnemyTypes) ?? null;
    const enemyUpgrades = world.get(GameConfigEnemyUpgrades) ?? null;
    const level = getLevel(world);
    if (!level) return null;
    const pathWaypoints = level.pathWaypoints;
    const enemyConfig = enemyTypes?.[enemyType];
    if (!enemyConfig || pathWaypoints.length === 0) return null;

    const pathIndex =
      forcedPathIndex !== undefined &&
      forcedPathIndex >= 0 &&
      forcedPathIndex < pathWaypoints.length
        ? forcedPathIndex
        : Math.floor(random() * pathWaypoints.length);
    const startPosition = getPositionAlongMultiplePaths(
      pathWaypoints,
      pathIndex,
      0
    );

    // Base stats: the enemy type's, overridden by `overrides`.
    const baseHealth = overrides?.health ?? enemyConfig.health;
    const baseSpeed = overrides?.speed ?? enemyConfig.speed;
    const baseReward = overrides?.reward ?? enemyConfig.reward;
    const baseSize = overrides?.size ?? enemyConfig.size;
    const baseHealthLoss = overrides?.healthLoss ?? enemyConfig.healthLoss;

    let health = baseHealth;
    let speed = baseSpeed;
    let regenFlat: number | undefined;
    let slowResistance: number | undefined;
    let dodgeChance: number | undefined;

    const reward = Math.round(
      baseReward * getTotalRewardMultiplierFromStack(applyUpgrades, enemyUpgrades)
    );

    const uniqueUpgradeIds = getUniqueUpgradeIdsInStackOrder(applyUpgrades);
    for (const upgradeId of uniqueUpgradeIds) {
      const upgrade = enemyUpgrades?.[upgradeId];
      if (!upgrade) continue;

      const stackTier = getStackTierForEnemy(upgradeId, applyUpgrades);
      const effect = getTieredUpgradeEffect(upgrade, stackTier);

      if (effect.healthMultiplier) {
        health = Math.round(health * effect.healthMultiplier);
      }
      if (effect.speedMultiplier) {
        speed *= effect.speedMultiplier;
      }
      if (effect.regenFlat !== undefined) {
        regenFlat = effect.regenFlat;
      }
      if (effect.slowResistance !== undefined) {
        slowResistance = Math.max(slowResistance ?? 0, effect.slowResistance);
      }
      if (effect.dodgeChance !== undefined) {
        dodgeChance = Math.max(dodgeChance ?? 0, effect.dodgeChance);
      }
    }

    const enemy: Enemy = {
      ...enemyConfig,
      id: getNextEnemyId(),
      type: enemyType,
      name: overrides?.name ?? enemyConfig.name,
      color: overrides?.color ?? enemyConfig.color,
      health,
      maxHealth: health,
      speed,
      reward,
      size: baseSize,
      healthLoss: baseHealthLoss,
      pathProgress: 0,
      pathIndex,
      x: startPosition.x,
      z: startPosition.z,
      upgrades: uniqueUpgradeIds,
      upgradeStacks: getUpgradeStacks(applyUpgrades),
      regenFlat,
      slowResistance,
      dodgeChance,
      // A boss can carry its own phase cycle even when the base type does not.
      phase: overrides?.phase ?? enemyConfig.phase,
      // Same for the speed ramp.
      speedRamp: overrides?.speedRamp ?? enemyConfig.speedRamp,
      // Same for the body model.
      model: overrides?.model ?? enemyConfig.model,
      // Same for the hit-flash tuning.
      hitFlash: overrides?.hitFlash ?? enemyConfig.hitFlash,
    };

    const entity = spawnEnemy(enemy);
    if (overrides?.isBoss) {
      entity.add(IsBoss);
    }
    if (overrides?.pathSwap) {
      entity.add(
        PathSwap({
          swaps: overrides.pathSwap.swaps,
          nextSwap: 0,
          telegraphReadyAt: 0,
          lastCrossAt: 0,
        })
      );
    }
    const levelEntity = world.queryFirst(IsLevel, PortalLastEnemyColor);
    const colors = levelEntity?.get(PortalLastEnemyColor);
    if (levelEntity && colors?.[pathIndex] !== enemy.color) {
      levelEntity.set(PortalLastEnemyColor, {
        ...colors,
        [pathIndex]: enemy.color,
      });
    }
    return enemy;
  };

  return {
    /** Alive-enemy count without building snapshot objects (the wave system
     * checks "is the field clear" up to three times per frame). */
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
     * Alive enemies plus pending deaths (`requestEnemyDeath`) and pending splits
     * (`splitRequest`). `getLivingEnemyCount` goes to zero the frame the killing
     * blow lands — counting the pending requests too means the wave system only
     * sees "cleared" once every death, including splitter children, resolved.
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

    spawnEnemy,
    spawnLevelEnemy,

    updateEnemy: (enemyId: number, updates: EnemyRuntimeUpdates): boolean => {
      const entity = enemyEntitiesById.get(enemyId);
      if (!entity) return false;

      const state = entity.get(EnemyState);
      if (!state) return false;

      const motion = entity.get(EnemyMotion);
      if (!motion) return false;

      const position = entity.get(Position);
      if (!position) return false;

      const updateKeys = Object.keys(updates) as Array<
        keyof EnemyRuntimeUpdates
      >;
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

      // Mirrors the original `{ ...current, ...updates }` spread, then mirrors
      // the hot keys onto the hot records.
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
        // Death is not settled here: the EnemyDeathSystem owns the kill.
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
     * A successful dodge roll cancels the whole hit and raises ENEMY_DODGED.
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

      // A phased Phantom drops the whole hit: no health change, no receipt, no
      // kill, no dodge roll.
      const phase = entity.get(EnemyPhase);
      if (phase?.isPhased) return false;

      if (
        enemy.health > 0 &&
        enemy.dodgeChance &&
        getGameplayRandom(world)() < enemy.dodgeChance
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
      // kill, so credit the kill only on the alive-to-dead transition.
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
        // Death is not settled here: the EnemyDeathSystem owns the kill.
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

      const effectiveSlowMultiplier =
        1 - (1 - slowMultiplier) * (1 - resistance);
      const slowUntil = currentTime + duration * (1 - resistance);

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
  };
});
