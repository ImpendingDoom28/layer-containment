import { cacheQuery, type Entity, Not, type World } from "koota";
import { Vector3 } from "three";

import {
  isLaserDischarging,
  LASER_CHARGE_DURATION,
  LASER_DISCHARGE_DURATION,
} from "../../constants/laserCharge";
import { DEPLOY_DURATION } from "../../constants/towerDeployment";
import { muzzlePosition } from "../../mechanics/muzzlePosition";
import { computeChainAdditionalHits } from "../../mechanics/chainLightning";
import { projectileActions } from "../actions/projectileActions";
import { getLivingEnemyList } from "../selectors/enemySnapshots";
import { EnemyState, IsEnemy } from "../traits/enemy";
import {
  AoE,
  ChainLightning,
  FireRate,
  Deployment,
  IsDisabled,
  IsTower,
  LastTarget,
  MuzzleCursor,
  Piercing,
  RelayBuffSource,
  RepickTime,
  SlowAffecting,
  Targeting,
  TurretYaw,
  TowerEffectiveStats,
  TowerFireState,
  TowerGrid,
  TowerTargeting as TowerTargetingTrait,
  toTowerSnapshot,
} from "../traits/tower";
import { Position } from "../traits/position";
import { IsRun, RunStatus } from "../traits/gameRun";
import { GameConfigScalars, GameConfigTowerTypes } from "../traits/gameConfig";
import type { Enemy, TowerConfig, TowerType } from "../../types/game";
import { towerFireReceipt } from "../traits/event";
import {
  findEnemiesInLine,
  getRayObstacleClipDistance,
  segmentCrossesObstacles,
  type LineOfSightObstacle,
} from "../../mechanics/mathUtils";
import { getPositionAlongMultiplePaths } from "../../level/pathUtils";
import { flatCombatPointToWorldPosition } from "../../level/planetSurfaceMapping";
import { isTargetStale, pickTowerTarget } from "../../mechanics/towerTargeting";
import { towerActions } from "../actions/towerActions";
import { IsLevel } from "../traits/level";
import { getLevel } from "../selectors/level";
import type { SimulationFrame } from "../../session/types";

// The `Targeting` relation must point at the enemy *entity*.
const findEnemyEntityById = (
  world: World,
  enemyId: number
): Entity | undefined =>
  world
    .query(IsEnemy, EnemyState)
    .find((e) => e.get(EnemyState)?.id === enemyId);

const BASE_FOOTPRINT_HALF = 0.4;

// A tower only fires within this aim arc, so a projectile never arcs sideways
// off a tower still swinging. 15 degrees.
export const TOWER_AIM_TOLERANCE = Math.PI / 12;

// Per-frame eased swing rate: `1 - exp(-lambda*dt)` of the remaining arc.
export const TOWER_TURN_LAMBDA = 8;

// Full target scan at most once per this interval (and immediately when the
// cached target dies/leaves range). 0.15s: ~7x cheaper than per-frame, and a
// target moves at most ~0.37 world units between re-picks — inside the aim
// tolerance, so a cached pick is never visibly wrong.
export const TOWER_TARGET_REPICK_INTERVAL = 0.15;

// Cached at module scope; relays excluded via `Not` (buff sources, not attackers).
const towerQuery = cacheQuery(
  IsTower,
  Not(RelayBuffSource),
  TowerGrid,
  Position,
  FireRate,
  TowerFireState,
  RepickTime,
  LastTarget,
  TurretYaw,
  MuzzleCursor,
  TowerTargetingTrait,
  TowerEffectiveStats
);

// Wrap a yaw difference to the shortest arc in (-PI, PI].
const normalizeAngleDelta = (delta: number): number => {
  let d = delta % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

// Yaw pointing the turret's rest muzzle (local +Z) at a flat direction.
export const yawToward = (
  towerX: number,
  towerZ: number,
  x: number,
  z: number
): number => Math.atan2(x - towerX, z - towerZ);

// Eased turn: `1 - exp(-8 * dt)` of the remaining arc per frame.
export const stepYaw = (from: number, to: number, dt: number): number =>
  from +
  normalizeAngleDelta(to - from) * (1 - Math.exp(-TOWER_TURN_LAMBDA * dt));

export type TowerCombatSystem = {
  tick: (frame: SimulationFrame) => void;
  reset: () => void;
  /** The logical yaw a turret has eased toward so far (0 before the first swing). */
  getTurretYaw: (towerId: number) => number;
  /** True while the tower has a live target and the aim pass drives its node. */
  hasTowerTarget: (towerId: number) => boolean;
};

export const createTowerCombatSystem = (
  world: World,
  getNextProjectileId: (reset?: boolean) => number
): TowerCombatSystem => {
  // Per-tower state lives in traits; entity destruction is the cleanup.
  const _muzzleWorld = new Vector3();
  // Cache keeps per-tick reads out of the trait store.
  let cachedTowerTypes: Record<TowerType, TowerConfig> | null = null;
  let cachedTowerHeight = 0;
  // Obstacles rebuilt only when the `IsLevel` entity changes.
  let cachedLevelEntity: Entity | null = null;
  let lineOfSightObstacles: LineOfSightObstacle[] = [];

  const reset = (): void => {
    // Run reset clears per-tower state in place; towers stay alive.
    towerActions(world).resetTowerCombatState();
    cachedTowerTypes = null;
    cachedTowerHeight = 0;
    cachedLevelEntity = null;
  };

  const getTurretYaw = (towerId: number): number =>
    towerActions(world).getTurretYaw(towerId);

  const hasTowerTarget = (towerId: number): boolean =>
    towerActions(world).hasTowerTarget(towerId);

  const tick = (frame: SimulationFrame) => {
    if (!frame.canResolveGameplay) return;

    // The `IsRun` entity's `RunStatus` is the simulation's source of truth.
    const runStatus = world.queryFirst(IsRun)?.get(RunStatus) ?? "menu";
    if (runStatus !== "playing" && runStatus !== "menu") return;
    const towerTypes = world.get(GameConfigTowerTypes) ?? null;
    if (cachedTowerTypes !== towerTypes) {
      cachedTowerTypes = towerTypes;
    }
    cachedTowerHeight = world.get(GameConfigScalars)?.towerHeight ?? 0;

    const levelEntity = world.queryFirst(IsLevel);
    if (!levelEntity) return;
    const level = getLevel(world);
    if (!level) return;
    if (cachedLevelEntity !== levelEntity) {
      cachedLevelEntity = levelEntity;
      lineOfSightObstacles = level.buildings.map((building) => ({
        x: building.x,
        z: building.z,
        halfWidth: building.width / 2,
        halfDepth: building.depth / 2,
      }));
      for (const path of level.pathWaypoints) {
        const base = path[path.length - 1];
        if (!base) continue;
        lineOfSightObstacles.push({
          x: base.x,
          z: base.z,
          halfWidth: BASE_FOOTPRINT_HALF,
          halfDepth: BASE_FOOTPRINT_HALF,
        });
      }
    }

    const enemies = getLivingEnemyList(world);
    const currentTime = frame.simulationTimeSeconds;

    const deployTime = frame.viewTimeSeconds ?? currentTime;
    for (const tower of world.query(Deployment)) {
      const { startedAt } = tower.get(Deployment)!;
      if (startedAt < 0) tower.set(Deployment, { startedAt: deployTime });
      else if (deployTime - startedAt >= DEPLOY_DURATION)
        tower.remove(Deployment);
    }

    world
      .query(towerQuery)
      .updateEach(
        (
          [
            grid,
            position,
            fireRate,
            fireState,
            repickTime,
            lastTarget,
            turretYaw,
            muzzleCursor,
            targeting,
            effectiveStats,
          ],
          entity
        ) => {
          const cfg = cachedTowerTypes?.[grid.type];
          if (!cfg) return;

          // Mid-deploy: does not fire or track.
          if (entity.has(Deployment)) return;

          // Disabled: release any held target so `hasTowerTarget` goes false
          // and the re-enabled tower re-selects on its first live frame.
          if (entity.has(IsDisabled)) {
            fireState.chargeStartedAt = -1;
            const heldTarget = entity.targetFor(Targeting);
            if (heldTarget) {
              entity.remove(Targeting(heldTarget));
            }
            return;
          }

          const charges =
            grid.type === "laser" && cfg.projectileType === "beam";
          if (
            charges &&
            isLaserDischarging(fireState.lastFireTime, currentTime)
          ) {
            return;
          }

          const tower = toTowerSnapshot(entity, cachedTowerTypes);

          const isVisible = (enemy: Enemy) =>
            !segmentCrossesObstacles(
              position.x,
              position.z,
              enemy.x,
              enemy.z,
              lineOfSightObstacles
            );

          // Throttled: full scan at most once per TOWER_TARGET_REPICK_INTERVAL.
          const lastRepick = repickTime.value;
          const shouldRepick =
            lastRepick === -1 ||
            currentTime - lastRepick >= TOWER_TARGET_REPICK_INTERVAL;

          // A missing cached id means the enemy is gone (health alone cannot
          // prove it — a removed enemy keeps its health).
          const cachedId =
            entity.targetFor(Targeting)?.get(EnemyState)?.id ?? -1;
          const cachedEnemy: Enemy | null =
            cachedId >= 0
              ? (enemies.find((e) => e.id === cachedId) ?? null)
              : null;

          let pickedTarget: Enemy | null = cachedEnemy;
          const cachedIsStale =
            pickedTarget === null ||
            isTargetStale(
              pickedTarget,
              position.x,
              position.z,
              effectiveStats.range,
              cfg.minRange,
              isVisible
            );
          if (shouldRepick || cachedIsStale) {
            pickedTarget = pickTowerTarget(
              enemies,
              targeting.value,
              {
                x: position.x,
                z: position.z,
                range: effectiveStats.range,
                minRange: cfg.minRange,
                lastTargetId: lastTarget.id,
              },
              isVisible
            );
            if (pickedTarget) {
              const targetEntity = findEnemyEntityById(world, pickedTarget.id);
              if (targetEntity) {
                const current = entity.targetFor(Targeting);
                if (current && current !== targetEntity) {
                  entity.remove(Targeting(current));
                }
                if (!current || current !== targetEntity) {
                  entity.add(Targeting(targetEntity));
                }
              }
            } else {
              const current = entity.targetFor(Targeting);
              if (current) {
                entity.remove(Targeting(current));
              }
            }
            repickTime.value = currentTime;
          }

          const currentYaw = turretYaw.yaw;
          let desiredYaw = currentYaw;
          let steppedYaw = currentYaw;
          if (pickedTarget) {
            desiredYaw = yawToward(
              position.x,
              position.z,
              pickedTarget.x,
              pickedTarget.z
            );
            steppedYaw = stepYaw(currentYaw, desiredYaw, frame.deltaSeconds);
            turretYaw.yaw = steppedYaw;
          }

          const readyAt = fireState.lastFireTime + fireRate.value;
          if (charges) {
            if (!pickedTarget) {
              fireState.chargeStartedAt = -1;
              return;
            }
            const chargeAt = readyAt - LASER_CHARGE_DURATION;
            if (fireState.chargeStartedAt < 0 && currentTime >= chargeAt) {
              // Keep continuous fire on its cooldown boundary. A newly
              // acquired target starts a full visible charge on this tick.
              fireState.chargeStartedAt = cachedIsStale
                ? currentTime
                : Math.max(chargeAt, currentTime - frame.deltaSeconds);
            }
            if (
              fireState.chargeStartedAt < 0 ||
              currentTime < fireState.chargeStartedAt + LASER_CHARGE_DURATION
            ) {
              return;
            }
          }

          if (
            pickedTarget &&
            Math.abs(normalizeAngleDelta(desiredYaw - steppedYaw)) >
              TOWER_AIM_TOLERANCE
          ) {
            return;
          }

          if (currentTime - fireState.lastFireTime < fireRate.value) return;

          if (!pickedTarget) return;

          let firedTarget = pickedTarget;
          let pierceEnemyIds: number[] | undefined;
          let chainAdditionalHits:
            Array<{ enemyId: number; damage: number }> | undefined;

          // Chain lightning is a behavior trait, not a type branch.
          const chain = entity.get(ChainLightning);
          if (chain) {
            chainAdditionalHits = computeChainAdditionalHits(
              tower,
              enemies,
              pickedTarget,
              effectiveStats.damage,
              effectiveStats.range,
              chain.maxChainHops,
              chain.chainDamageMultiplierPerHop,
              lineOfSightObstacles
            );
          }

          const piercing = entity.get(Piercing);
          if (piercing && piercing.maxPierce > 0) {
            const dx = pickedTarget.x - position.x;
            const dz = pickedTarget.z - position.z;
            const distToTarget = Math.hypot(dx, dz);

            if (distToTarget > 0) {
              const dirX = dx / distToTarget;
              const dirZ = dz / distToTarget;
              const beamLength = Math.min(
                distToTarget * 1.5,
                getRayObstacleClipDistance(
                  position.x,
                  position.z,
                  dirX,
                  dirZ,
                  lineOfSightObstacles
                )
              );
              const extendedX = position.x + dirX * beamLength;
              const extendedZ = position.z + dirZ * beamLength;
              const enemiesInLine = findEnemiesInLine(
                enemies,
                position.x,
                position.z,
                extendedX,
                extendedZ,
                piercing.maxPierce
              );

              if (enemiesInLine.length === 0) return;
              firedTarget = enemiesInLine[enemiesInLine.length - 1];
              pierceEnemyIds = enemiesInLine.map((enemy) => enemy.id);
            }
          }

          const aoe = entity.get(AoE);
          const slow = entity.get(SlowAffecting);

          const planetRadius = level.radius;
          const targetPathPos = getPositionAlongMultiplePaths(
            level.pathWaypoints,
            firedTarget.pathIndex,
            firedTarget.pathProgress
          );

          const muzzleOffsets = cfg.muzzle?.muzzleOffsets;
          const muzzleSpec = muzzleOffsets?.length
            ? muzzleOffsets[muzzleCursor.index % muzzleOffsets.length]
            : cfg.muzzle?.muzzle;
          if (muzzleOffsets?.length) {
            muzzleCursor.index =
              (muzzleCursor.index + 1) % muzzleOffsets.length;
          }
          const startWorld = _muzzleWorld;
          if (muzzleSpec && grid.type !== "relay") {
            muzzlePosition(
              grid.type,
              muzzleSpec,
              steppedYaw,
              position,
              planetRadius,
              level.tileSize,
              startWorld
            );
          } else {
            const emitterAlongNormal =
              grid.type === "laser"
                ? cachedTowerHeight * 0.5
                : cachedTowerHeight * 0.7;
            flatCombatPointToWorldPosition(
              position.x,
              position.z,
              emitterAlongNormal,
              planetRadius,
              startWorld
            );
          }
          const targetWorld = flatCombatPointToWorldPosition(
            firedTarget.x,
            firedTarget.z,
            targetPathPos.y + firedTarget.size,
            planetRadius
          );

          projectileActions(world).spawnProjectile({
            id: getNextProjectileId(),
            towerId: grid.id,
            towerType: grid.type,
            startX: startWorld.x,
            startY: startWorld.y,
            startZ: startWorld.z,
            damage: effectiveStats.damage,
            speed: cfg.projectileSpeed,
            range: effectiveStats.range,
            color: cfg.color,
            slowAmount: slow?.amount ?? cfg.slowAmount,
            slowDuration: slow?.duration ?? cfg.slowDuration,
            aoeRadius: aoe?.radius ?? cfg.aoeRadius,
            maxPierce: piercing?.maxPierce ?? cfg.maxPierce,
            projectileType: cfg.projectileType,
            targetX: targetWorld.x,
            targetY: targetWorld.y,
            targetZ: targetWorld.z,
            targetId: firedTarget.id,
            pierceEnemyIds,
            chainAdditionalHits,
            beamExpiresAt: charges
              ? currentTime + LASER_DISCHARGE_DURATION
              : undefined,
          });

          lastTarget.id = firedTarget.id;
          fireState.lastFireTime = currentTime;
          if (charges) fireState.chargeStartedAt = -1;
          world.spawn(
            towerFireReceipt({
              towerId: grid.id,
              towerType: grid.type,
              laserFiredAt: charges ? currentTime : undefined,
              worldPosition: {
                x: startWorld.x,
                y: startWorld.y,
                z: startWorld.z,
              },
              muzzleLocal: muzzleSpec
                ? { x: muzzleSpec.x, y: muzzleSpec.y, z: muzzleSpec.z }
                : null,
            })
          );
        }
      );
  };

  return {
    tick,
    reset,
    getTurretYaw,
    hasTowerTarget,
  };
};
