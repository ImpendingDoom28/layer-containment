import { cacheQuery, type Entity, Not, type World } from "koota";
import { Vector3 } from "three";

import { computeChainAdditionalHits } from "../chainLightning";
import { projectileActions } from "../ecs/actions/projectileActions";
import { getLivingEnemyList } from "../ecs/selectors/enemySnapshots";
import { EnemyState, IsEnemy } from "../ecs/traits/enemy";
import {
  AoE,
  ChainLightning,
  FireRate,
  IsDeploying,
  IsDisabled,
  IsTower,
  LastTarget,
  MuzzleCursor,
  Piercing,
  RelayBuffSource,
  RepickTime,
  SlowAffecting,
  Targeting,
  TurretNodeRef,
  TurretYaw,
  TowerEffectiveStats,
  TowerFireState,
  TowerGrid,
  TowerTargeting as TowerTargetingTrait,
  toTowerSnapshot,
} from "../ecs/traits/tower";
import { Position } from "../ecs/traits/position";
import { IsRun, RunStatus } from "../ecs/traits/gameRun";
import {
  GameConfigScalars,
  GameConfigTowerTypes,
} from "../ecs/traits/gameConfig";
import type { Enemy, TowerConfig, TowerType } from "../types/game";
import { towerFireReceipt } from "../ecs/traits/event";
import {
  findEnemiesInLine,
  getRayObstacleClipDistance,
  segmentCrossesObstacles,
  type LineOfSightObstacle,
} from "../../utils/mathUtils";
import { getPositionAlongMultiplePaths } from "../../utils/pathUtils";
import { flatCombatPointToWorldPosition } from "../../utils/planetSurfaceMapping";
import { isTargetStale, pickTowerTarget } from "../../utils/towerTargeting";
import { towerActions } from "../ecs/actions/towerActions";
import { IsLevel } from "../ecs/traits/level";
import { getLevel } from "../ecs/selectors/level";
import type { SimulationFrame } from "./types";

// Small helper: the `Targeting` relation must point at the enemy *entity*,
// so resolve the enemy domain id to its entity before linking.
const findEnemyEntityById = (
  world: World,
  enemyId: number
): Entity | undefined =>
  world
    .query(IsEnemy, EnemyState)
    .find((e) => e.get(EnemyState)?.id === enemyId);

const BASE_FOOTPRINT_HALF = 0.4;

// A tower only fires once its barrel is within this angle (the shortest arc)
// of the target, so a projectile never arcs sideways off a tower still
// swinging around. 15 degrees.
export const TOWER_AIM_TOLERANCE = Math.PI / 12;

// Per-frame eased swing rate for the turret turning toward its target (the same
// exponential ease the enemies use to turn their facing): `1 - exp(-lambda*dt)`
// of the remaining arc per frame, so the swing decelerates as it converges.
export const TOWER_TURN_LAMBDA = 8;

// A tower re-runs its full target selection (the range + line-of-sight scan
// over every enemy) at most once per this interval, and immediately whenever
// the cached target dies, leaves the range, or loses line of sight. The
// per-frame pass reuses the cached target in between, so the turret keeps
// swinging at the same enemy while the scan budget is spent once per tower
// instead of once per frame. 0.15s: ~7x cheaper than every frame, yet a
// target can traverse at most speed * 0.15 ≈ 0.37 world units between re-picks
// — well inside the aim tolerance and the enemy size, so a cached pick is
// never visibly wrong.
export const TOWER_TARGET_REPICK_INTERVAL = 0.15;

// The tower query, cached at module scope (the README's `cacheQuery` pattern):
// it runs every frame over every tower, and the cached ref skips the per-call
// query hashing. Relays are excluded at the query level (the `Not` modifier):
// they are buff sources, not attackers.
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

// Wrap a yaw difference to the shortest arc in (-PI, PI], so comparing
// e.g. -170 deg against +170 deg reads as a 20 deg turn, not 340.
export const normalizeAngleDelta = (delta: number): number => {
  let d = delta % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

// Yaw (about Y) pointing the turret's rest muzzle (local +Z) at a flat
// (x, z) direction from the tower: yaw = atan2(dx, dz).
export const yawToward = (
  towerX: number,
  towerZ: number,
  x: number,
  z: number
): number => Math.atan2(x - towerX, z - towerZ);

// Eased turn of `from` toward `to` with rate TOWER_TURN_LAMBDA (the same ease
// the enemies use for their facing): `1 - exp(-8 * dt)` of the remaining arc
// per frame, so the swing decelerates as it converges.
export const stepYaw = (from: number, to: number, dt: number): number =>
  from +
  normalizeAngleDelta(to - from) * (1 - Math.exp(-TOWER_TURN_LAMBDA * dt));

export type TowerCombatSystem = {
  tick: (frame: SimulationFrame) => void;
  reset: () => void;
  /** The logical yaw a turret has eased toward so far (0 before the first swing). */
  getTurretYaw: (towerId: number) => number;
  /** True while the tower has a live picked target and the aim pass is
   *  driving its turret node, so the view layer's idle scan leaves the
   *  node's yaw alone. */
  hasTowerTarget: (towerId: number) => boolean;
};

export const createTowerCombatSystem = (
  world: World,
  getNextProjectileId: (reset?: boolean) => number
): TowerCombatSystem => {
  // The 8 per-tower Maps (fireTimes, lastTargets, turretYaws, cachedTargets,
  // repickTimes, deployingTowers, muzzleOffsetsCursor, turretNodes) are gone:
  // every one of them is now a trait (TowerFireState, LastTarget, TurretYaw,
  // the Targeting relation, RepickTime, IsDeploying, MuzzleCursor,
  // TurretNodeRef). Destruction of the entity is the cleanup — koota also
  // sweeps the exclusive Targeting pairs in both directions on destroy, so no
  // per-tick stale-map sweeps are needed.
  const _muzzleWorld = new Vector3();
  // The tower catalog is the game config, published on the world; the cache
  // keeps the per-tick reads out of the trait store (the config is loaded once
  // per session, so the reference changes only on a config reload).
  let cachedTowerTypes: Record<TowerType, TowerConfig> | null = null;
  let cachedTowerHeight = 0;
  // The level's static data (LOS buildings + the path end footprints) is
  // cached per `IsLevel` entity: it changes only on level load, so the
  // obstacles list is rebuilt only when the entity changes.
  let cachedLevelEntity: Entity | null = null;
  let lineOfSightObstacles: LineOfSightObstacle[] = [];

  const reset = (): void => {
    // The per-tower state (fire cooldown, focused target, yaw, repick time)
    // lives in the entities themselves; a run reset clears it in place — the
    // towers stay alive (the level store re-spawns the level's pre-placed
    // towers through `towerActions.spawnTower`, which destroys any existing
    // entity with the same id first).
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

    // The run's live status is the `IsRun` entity's `RunStatus` (the
    // simulation's source of truth; no run entity means the menu). The tower
    // catalog and height are the game config, published on the world (the
    // simulation reads it from there instead of the game store).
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

    // Towers are entities now: one query over `IsTower` instead of the store's
    // `towers` array. Relays are buff sources (their behavior is the
    // `RelayBuffSource` trait), not attackers: the `Not` modifier excludes them
    // at the query level instead of a `type === "relay"` branch or an in-loop
    // trait check.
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

          // A tower mid-deploy (its placement drop still in flight) does not
          // fire or track — the mass has not finished settling.
          if (entity.has(IsDeploying)) return;

          // A tower inside a corrupter's field is disabled — no fire, no
          // tracking (the CorrupterAuraSystem owns the tag; the field lifts
          // the moment the corrupter leaves the tower's radius). Release any
          // target it had picked before it was disabled: leaving the
          // `Targeting` relation in place would keep `hasTowerTarget` true
          // (suppressing the view's idle scan) and the stale pick would only be
          // cleared on the next re-pick. Dropping it here means the re-enabled
          // tower re-selects a valid target on its first live frame.
          if (entity.has(IsDisabled)) {
            const heldTarget = entity.targetFor(Targeting);
            if (heldTarget) {
              entity.remove(Targeting(heldTarget));
            }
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

          // Target selection is throttled: the full range + line-of-sight scan
          // over every enemy runs at most once per TOWER_TARGET_REPICK_INTERVAL
          // (on the pause-adjusted simulation clock), or immediately when the
          // cached target is no longer usable. The `Targeting` relation (an
          // exclusive koota relation) holds the picked enemy entity instead of
          // the old `cachedTargets` map.
          const lastRepick = repickTime.value;
          const shouldRepick =
            lastRepick === -1 ||
            currentTime - lastRepick >= TOWER_TARGET_REPICK_INTERVAL;

          // The cached target is resolved by id against this frame's living
          // list: an enemy that died or was removed at the base is simply
          // absent, so a missing cached id is a stale-target signal (the old
          // `_livingEnemies` reference check is the same idea — a removed
          // enemy keeps its health, so health alone cannot prove it is gone).
          // The relation holds the target's *entity*; the enemy's domain id
          // (what the living list is keyed by) lives on its `EnemyState`.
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

          // Turret aim: the logical yaw lives in the `TurretYaw` trait (not a
          // map); the view layer writes the live turret node into the
          // `TurretNodeRef` AoS trait, and the sim mirrors the yaw onto it.
          const node = entity.get(TurretNodeRef);
          const currentYaw = node ? node.rotation.y : turretYaw.yaw;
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
            if (node) {
              node.rotation.y = steppedYaw;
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

          // Chain lightning is a behavior trait, not a type branch: an entity
          // with `ChainLightning` computes the hop chain; the combat code has
          // zero `tower.type === "chain"` branching.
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
          const muzzleNode = entity.get(TurretNodeRef);
          if (muzzleSpec && muzzleNode) {
            // The muzzle tip in the tower's local frame (the turret node's
            // yaw rotates the barrel, but the tip's offset from the tower's
            // axis is fixed in the tower's frame). Map it through the same
            // sphere projection as the targets: the projectile sim, the
            // beam/trail pools and the fire receipt all live in the flat
            // (unrotated) planet frame, so baking the live node's world
            // matrix here would double-rotate the shot whenever the planet
            // itself spins (the menu's title spin turns the tower group
            // under a stationary camera).
            const muzzleAlongNormal = cachedTowerHeight * muzzleSpec.y;
            flatCombatPointToWorldPosition(
              position.x + muzzleSpec.x,
              position.z + muzzleSpec.z,
              muzzleAlongNormal,
              planetRadius,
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
          });

          lastTarget.id = firedTarget.id;
          fireState.lastFireTime = currentTime;
          world.spawn(
            towerFireReceipt({
              towerId: grid.id,
              towerType: grid.type,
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
