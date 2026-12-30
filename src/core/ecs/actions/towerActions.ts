import { createActions, type Entity, type World } from "koota";
import type { Object3D } from "three";

import { tileToWorldCoordinate } from "../../../utils/levelEditor";
import { recomputeTowerStatsForWorld } from "../systems/relayBuffSystem";
import { getTowerPlacementDenyReason } from "../../utils/towerPlacementDenyReason";
import { getTowerSellPrice } from "../../utils/towerSellPrice";
import { towerShopRowElementId } from "../../utils/towerShopRowElementId";
import { statsActions } from "./statsActions";
import { runMoneyActions, getEffectiveBalance } from "./moneyActions";
import {
  AoE,
  ChainLightning,
  FireRate,
  IsDeploying,
  IsSelectedTower,
  IsTower,
  LastTarget,
  MuzzleCursor,
  Piercing,
  PlacedBetweenWaves,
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
} from "../traits/tower";
import { Position } from "../traits/position";
import type { TowerTargeting, TowerType } from "../../types/game";
import { GameConfigScalars, GameConfigTowerTypes } from "../traits/gameConfig";
import {
  towerPlacedReceipt,
  towerSoldReceipt,
  uiActionDeniedReceipt,
} from "../traits/event";
import { getGameplayEntityIds } from "../gameplayEntityIds";
import { getLevel } from "../selectors/level";
import { getTowersFromWorld } from "../selectors/towerSnapshots";
import { getTilePlacementState } from "../../../utils/tilePlacement";

// A re-spawn (same id) destroys the previous entity first, so koota's destroy
// path cleans up the exclusive `Targeting` relation pairs — no manual sweeps.
const spawnTowerEntity = (
  world: World,
  towerEntitiesById: Map<number, Entity>,
  id: number,
  type: TowerType,
  gridX: number,
  gridZ: number,
  x: number,
  z: number,
  placedBetweenWaves: boolean
): Entity => {
  // The tower catalog is the game config, published on the world (the sim
  // reads it from there, not the game store).
  const cfg = (world.get(GameConfigTowerTypes) ?? null)?.[type] ?? null;
  const existing = towerEntitiesById.get(id);
  if (existing && existing.isAlive()) existing.destroy();

  const entity = world.spawn(
    IsTower,
    TowerGrid({ id, type, gridX, gridZ }),
    Position({ x, y: 0, z }),
    TowerFireState,
    RepickTime,
    LastTarget,
    TurretYaw,
    MuzzleCursor,
    FireRate({ value: cfg?.fireRate ?? 1 }),
    // Falls back to "nearest" when the config is missing.
    TowerTargetingTrait({ value: cfg?.targeting ?? "nearest" }),
    // The RelayBuffSystem's recompute fills it in; the combat query requires
    // the trait to be present.
    TowerEffectiveStats()
  );
  entity.add(TurretNodeRef());

  if (cfg?.maxPierce) {
    entity.add(Piercing({ maxPierce: cfg.maxPierce }));
  }
  if (type === "slow") {
    entity.add(
      SlowAffecting({
        amount: cfg?.slowAmount ?? 0.7,
        duration: cfg?.slowDuration ?? 3,
      })
    );
  }
  if (type === "chain") {
    entity.add(
      ChainLightning({
        maxChainHops: cfg?.maxChainHops ?? 3,
        chainDamageMultiplierPerHop: cfg?.chainDamageMultiplierPerHop ?? 0.85,
      })
    );
  }
  if (cfg?.aoeRadius) {
    entity.add(AoE({ radius: cfg.aoeRadius }));
  }
  if (type === "relay" && cfg) {
    entity.add(
      RelayBuffSource({
        damageFraction: cfg?.relayNeighborDamageBonusFraction ?? 0,
        rangeFraction: cfg?.relayNeighborRangeBonusFraction ?? 0,
        diminishingFactor: cfg?.relayDiminishingFactor ?? 0.5,
      })
    );
  }
  // The full-refund tag is only added when the run's difficulty allows it.
  if (
    placedBetweenWaves &&
    (world.get(GameConfigScalars)?.fullRefund ?? true)
  ) {
    entity.add(PlacedBetweenWaves);
  }

  towerEntitiesById.set(id, entity);

  // Recompute on a settled world: a query-add event would fire mid-spawn,
  // before the new tower's traits exist (and koota does not persist SoA writes
  // from inside a query event anyway).
  recomputeTowerStatsForWorld(world);
  return entity;
};

/** Laser emitter height is 0.5H; the other towers use 0.7H. */
const getEmitterAlongNormal = (type: TowerType, towerHeight: number): number =>
  type === "laser" ? towerHeight * 0.5 : towerHeight * 0.7;

export const towerActions = createActions((world) => {
  const towerEntitiesById = new Map<number, Entity>();
  return {
    /** Spawns a tower entity (level pre-placed towers, test fixtures). */
    spawnTower: (
      id: number,
      type: TowerType,
      gridX: number,
      gridZ: number,
      x: number,
      z: number,
      placedBetweenWaves = false
    ): Entity =>
      spawnTowerEntity(
        world,
        towerEntitiesById,
        id,
        type,
        gridX,
        gridZ,
        x,
        z,
        placedBetweenWaves
      ),

    /**
     * Places a tower: validates money + blockage, spends the cost, raises the
     * purchase and `TOWER_PLACED` events. Returns `undefined` when denied (the
     * denial event is raised here too).
     */
    placeTower: (
      type: TowerType,
      gridX: number,
      gridZ: number,
      placedBetweenWaves: boolean
    ): Entity | undefined => {
      const id = getGameplayEntityIds(world).tower.getNextId();
      // The game config is published on the world (not the game store).
      const scalars = world.get(GameConfigScalars);
      const cfg = (world.get(GameConfigTowerTypes) ?? null)?.[type] ?? null;
      if (!cfg || !scalars) return undefined;

      // Read the balance *after* receipts raised this frame (a second placement
      // in the same frame must see the first one's committed debit), so
      // `getEffectiveBalance` — not the raw balance.
      const balance = getEffectiveBalance(world);
      const level = getLevel(world);
      const gridSize = level?.gridSize ?? 0;
      const placementState = getTilePlacementState({
        gridX,
        gridZ,
        blockage: level?.blockage ?? null,
        towers: getTowersFromWorld(world),
      });
      const denyReason = getTowerPlacementDenyReason(
        balance >= cfg.cost,
        placementState
      );
      if (denyReason) {
        const x = tileToWorldCoordinate(gridX, gridSize, scalars.tileSize);
        const z = tileToWorldCoordinate(gridZ, gridSize, scalars.tileSize);
        // Raise the receipt (drained onto the bus in the same frame) instead of
        // emitting `gameEvents` directly. The position rides only for blocked
        // tiles — the scene's ripple reads x/z only.
        world.spawn(
          uiActionDeniedReceipt({
            reason: denyReason,
            towerType: type,
            elementId: towerShopRowElementId(type),
            worldPosition: denyReason === "blocked_tile" ? { x, z } : null,
          })
        );
        return undefined;
      }

      const x = tileToWorldCoordinate(gridX, gridSize, scalars.tileSize);
      const z = tileToWorldCoordinate(gridZ, gridSize, scalars.tileSize);
      const entity = spawnTowerEntity(
        world,
        towerEntitiesById,
        id,
        type,
        gridX,
        gridZ,
        x,
        z,
        placedBetweenWaves
      );

      runMoneyActions(world).spendMoney(cfg.cost);
      // No-op when no run is being tracked.
      statsActions(world).recordTowerPurchase(type, cfg.cost);
      // The pending shop selection stays selected after placement so the player
      // can place several towers of the same type in a row.

      world.spawn(
        towerPlacedReceipt({
          towerId: id,
          towerType: type,
          gridX,
          gridZ,
          worldPosition: {
            x,
            y: getEmitterAlongNormal(type, scalars.towerHeight),
            z,
          },
        })
      );
      return entity;
    },

    /**
     * Sells a placed tower: refunds (full price when placed between waves, else
     * the standard fraction), raises `TOWER_SOLD`, destroys the entity.
     */
    sellTower: (towerId: number): boolean => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return false;

      // The game config is published on the world (not the game store).
      const scalars = world.get(GameConfigScalars);
      const snapshot = toTowerSnapshot(
        entity,
        world.get(GameConfigTowerTypes) ?? null
      );
      if (!scalars) return false;
      const sellPrice = getTowerSellPrice(
        snapshot,
        scalars.towerSellPriceMultiplier
      );
      runMoneyActions(world).addMoney(sellPrice);

      const position = entity.get(Position);
      world.spawn(
        towerSoldReceipt({
          towerId,
          towerType: snapshot.type,
          sellPrice,
          worldPosition: {
            x: position?.x ?? 0,
            y: getEmitterAlongNormal(snapshot.type, scalars.towerHeight),
            z: position?.z ?? 0,
          },
        })
      );

      if (entity.has(IsSelectedTower)) entity.remove(IsSelectedTower);
      towerEntitiesById.delete(towerId);
      entity.destroy();
      // A removed relay changes the buffs of its neighbors: recompute.
      recomputeTowerStatsForWorld(world);
      return true;
    },

    /** Removes a tower without a refund (level reset, scene teardown). */
    removeTower: (towerId: number): boolean => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return false;
      towerEntitiesById.delete(towerId);
      entity.destroy();
      // A removed relay changes the buffs of its neighbors: recompute.
      recomputeTowerStatsForWorld(world);
      return true;
    },

    /** Destroys every tower entity. */
    clearAllTowers: (): void => {
      for (const entity of towerEntitiesById.values()) {
        entity.destroy();
      }
      towerEntitiesById.clear();
      // The tower set is now empty: recompute so no stale stats remain.
      recomputeTowerStatsForWorld(world);
    },

    /** Resets the per-tower combat state to defaults WITHOUT destroying the tower. */
    resetTowerCombatState: (): void => {
      for (const entity of world.query(IsTower)) {
        entity.set(TowerFireState, { lastFireTime: 0 });
        entity.set(LastTarget, { id: -1 });
        entity.set(TurretYaw, { yaw: 0 });
        entity.set(MuzzleCursor, { index: 0 });
        entity.set(RepickTime, { value: -1 });
        const targeted = entity.targetFor(Targeting);
        if (targeted) entity.remove(Targeting(targeted));
        if (entity.has(IsDeploying)) entity.remove(IsDeploying);
        // Clear the stale reference so the sim does not mirror yaw onto an
        // unmounted node; the render layer re-registers on re-mount.
        if (entity.get(TurretNodeRef) !== null)
          entity.set(TurretNodeRef, () => null);
      }
    },

    /** While set, the sim keeps the tower from firing or tracking. */
    markTowerDeploying: (towerId: number, deploying: boolean): void => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return;
      if (deploying) {
        if (!entity.has(IsDeploying)) entity.add(IsDeploying);
      } else if (entity.has(IsDeploying)) {
        entity.remove(IsDeploying);
      }
    },

    /**
     * Registers the turret's live Object3D node: the sim mirrors the logical yaw
     * onto it. `null` unregisters. Sim and view share the world as the only
     * communication channel (the old React-callback bridge is gone).
     */
    registerTurretNode: (towerId: number, node: Object3D | null): void => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return;
      const current = entity.get(TurretNodeRef);
      if (node) {
        if (current !== node) entity.set(TurretNodeRef, () => node);
      } else if (current !== null) {
        entity.set(TurretNodeRef, () => null);
      }
    },

    /** The logical yaw the turret has eased toward so far (0 before the first swing). */
    getTurretYaw: (towerId: number): number =>
      towerEntitiesById.get(towerId)?.get(TurretYaw)?.yaw ?? 0,

    /** True while the tower has a live picked target. */
    hasTowerTarget: (towerId: number): boolean => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return false;
      return entity.targetFor(Targeting) !== undefined;
    },

    /** Toggles the `IsSelectedTower` tag; `null` clears the selection. */
    selectTower: (towerId: number | null): void => {
      if (towerId === null) {
        const selected = world.queryFirst(IsTower, IsSelectedTower);
        if (selected) selected.remove(IsSelectedTower);
        return;
      }
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return;
      const previous = world.queryFirst(IsTower, IsSelectedTower);
      if (previous && previous !== entity) previous.remove(IsSelectedTower);
      if (!entity.has(IsSelectedTower)) entity.add(IsSelectedTower);
    },

    /** The tower's effective (relay-buff-adjusted) combat stats. */
    getEffectiveStats: (towerId: number): { damage: number; range: number } => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return { damage: 0, range: 0 };
      const stats = entity.get(TowerEffectiveStats);
      if (!stats) return { damage: 0, range: 0 };
      return { damage: stats.damage, range: stats.range };
    },

    /** Updates the tower's targeting strategy. */
    updateTowerTargeting: (
      towerId: number,
      targeting: TowerTargeting
    ): void => {
      const entity = towerEntitiesById.get(towerId);
      if (!entity) return;
      entity.set(TowerTargetingTrait, { value: targeting });
    },
  };
});

export type TowerActions = ReturnType<typeof towerActions>;
