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
import { getLevel } from "../selectors/level";
import { getTowersFromWorld } from "../selectors/towerSnapshots";
import { getTilePlacementState } from "../../../utils/tilePlacement";

/** Tower id → entity registry; internal to the tower domain. */
const towerEntitiesById = new Map<number, Entity>();

/**
 * Spawns a tower entity from the placement data. A re-spawn (same id)
 * destroys the previous entity first, so the exclusive `Targeting` relation
 * pairs are cleaned up in both directions by koota's destroy path — no
 * manual stale-map sweeps.
 */
const spawnTowerEntity = (
  world: World,
  id: number,
  type: TowerType,
  gridX: number,
  gridZ: number,
  x: number,
  z: number,
  placedBetweenWaves: boolean
): Entity => {
  // The tower catalog is the game config, published on the world (the sim
  // reads it from there instead of the game store).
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
    // The configured strategy (e.g. the laser's "furthest"), falling back to
    // "nearest" when the config is missing.
    TowerTargetingTrait({ value: cfg?.targeting ?? "nearest" }),
    // The RelayBuffSystem's recompute (on the spawn's query-add event) fills
    // it in; the combat query requires the trait to be present.
    TowerEffectiveStats()
  );
  entity.add(TurretNodeRef());

  // Per-behavior traits are derived from the tower type's game config, so a
  // "chain tower" is just an entity with `ChainLightning` — zero
  // `tower.type === "chain"` branching in the combat system.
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
  // Hard disables the build-phase full refund: the full-refund tag is only
  // added when the run's difficulty allows it (the sell action reads the flag
  // from the world's scalars).
  if (placedBetweenWaves && (world.get(GameConfigScalars)?.fullRefund ?? true)) {
    entity.add(PlacedBetweenWaves);
  }

  towerEntitiesById.set(id, entity);

  // The tower set changed: recompute relay-adjusted stats on a settled world.
  // (A query-add event would fire mid-spawn, before the new tower's
  // `TowerGrid`/`TowerEffectiveStats` exist — and koota does not persist SoA
  // writes made from inside a query event anyway.)
  recomputeTowerStatsForWorld(world);
  return entity;
};

/** The laser's fallback emitter height (world units); the other towers use 0.7H. */
const getEmitterAlongNormal = (type: TowerType, towerHeight: number): number =>
  type === "laser" ? towerHeight * 0.5 : towerHeight * 0.7;

export const towerActions = createActions((world) => ({
  /**
   * Spawns a tower entity (level pre-placed towers, test fixtures). A
   * re-spawn with the same id destroys the previous entity first.
   */
  spawnTower: (
    id: number,
    type: TowerType,
    gridX: number,
    gridZ: number,
    x: number,
    z: number,
    placedBetweenWaves = false
  ): Entity =>
    spawnTowerEntity(world, id, type, gridX, gridZ, x, z, placedBetweenWaves),

  /**
   * Places a player-chosen tower on a tile: validates money + blockage,
   * spends the cost, raises the purchase receipt (`moneySpentRequest` is
   * raised by the stats actions) and the `TOWER_PLACED` event — all in one
   * place, like the enemy actions do. Returns `undefined` when the placement
   * was denied (the denial event is raised here too).
   */
  placeTower: (
    id: number,
    type: TowerType,
    gridX: number,
    gridZ: number,
    placedBetweenWaves: boolean
  ): Entity | undefined => {
    // The tower catalog and the config scalars are the game config, published
    // on the world (the sim reads it from there instead of the game store).
    const scalars = world.get(GameConfigScalars);
    const cfg = (world.get(GameConfigTowerTypes) ?? null)?.[type] ?? null;
    if (!cfg || !scalars) return undefined;

    // The balance lives on the run entity and the placement statics (grid
    // size, blockage) on the level entity — the world is the source of truth
    // for both now, so the placement check reads them from there instead of
    // the level store's cache.
    // The check reads the balance *after* the receipts already raised this
    // frame (a second placement in the same frame must see the first one's
    // committed debit), so `getEffectiveBalance` — not the raw balance.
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
      // The rejection is a world-state transition: raise the receipt (the
      // event sink drains it onto the bus in the same frame) instead of
      // emitting `gameEvents` directly. The scene plays the blocked-tile
      // ripple only when the rejected action points at an on-field tile (the
      // ripple reads x/z only), so the position rides only for blocked tiles.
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
      id,
      type,
      gridX,
      gridZ,
      x,
      z,
      placedBetweenWaves
    );

    runMoneyActions(world).spendMoney(cfg.cost);
    // The stats receipt is raised by the stats actions (moneySpentRequest);
    // a no-op when no run is being tracked.
    statsActions(world).recordTowerPurchase(type, cfg.cost);
    // The pending shop selection stays selected after a successful placement
    // so the player can place several towers of the same type in a row; the
    // player cancels it themselves (Esc, the Cancel button, or clicking the
    // selected shop row again).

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
   * Sells a placed tower: refunds (full price when placed between waves,
   * else the standard fraction), raises `TOWER_SOLD` and destroys the entity
   * (koota cleans up the `Targeting` relation pair in both directions).
   */
  sellTower: (towerId: number): boolean => {
    const entity = towerEntitiesById.get(towerId);
    if (!entity) return false;

    // The tower catalog and the sell multiplier are the game config,
    // published on the world (the sim reads it from there instead of the
    // game store).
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

  /**
   * Removes a tower without a refund (level reset, scene teardown): destroys
   * the entity; koota's destroy path cleans up the exclusive `Targeting`
   * pairs in both directions, so no stale-map sweeps are needed.
   */
  removeTower: (towerId: number): boolean => {
    const entity = towerEntitiesById.get(towerId);
    if (!entity) return false;
    towerEntitiesById.delete(towerId);
    entity.destroy();
    // A removed relay changes the buffs of its neighbors: recompute.
    recomputeTowerStatsForWorld(world);
    return true;
  },

  /** Destroys every tower entity (level reset / new run). */
  clearAllTowers: (): void => {
    for (const entity of towerEntitiesById.values()) {
      entity.destroy();
    }
    towerEntitiesById.clear();
    // The tower set is now empty: recompute so no stale stats remain.
    recomputeTowerStatsForWorld(world);
  },

  /**
   * Resets the per-tower combat state (fire cooldown, focused target, turret
   * yaw, repick time, muzzle cursor, deploy flag) to defaults WITHOUT
   * destroying the tower — the run-reset path. The level load then re-spawns
   * the level's pre-placed towers through `spawnTower`, and the render layer
   * re-registers the turret nodes on re-mount.
   */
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
      // The render layer re-registers the live node on re-mount; clear the
      // stale reference so the sim does not mirror yaw onto an unmounted node.
      if (entity.get(TurretNodeRef) !== null)
        entity.set(TurretNodeRef, () => null);
    }
  },

  /**
   * Marks a tower while its placement drop is still in flight: the sim keeps
   * it from firing or tracking until the drop settles, when the view removes
   * the `IsDeploying` tag.
   */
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
   * The render layer registers the turret's live Object3D node into the
   * `TurretNodeRef` AoS trait: the sim reads the node from the trait and
   * mirrors the logical yaw onto it (and transforms the muzzle point by the
   * node's live world matrix). `null` unregisters (unmount / fallback).
   * With this, sim and view share the world as the only communication
   * channel — the old React-callback bridge is gone.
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

  /**
   * The logical yaw the turret has eased toward so far (0 before the first
   * swing). The view layer's idle scan leaves the node's yaw alone while a
   * target is live.
   */
  getTurretYaw: (towerId: number): number =>
    towerEntitiesById.get(towerId)?.get(TurretYaw)?.yaw ?? 0,

  /** True while the tower has a live picked target (the `Targeting` relation). */
  hasTowerTarget: (towerId: number): boolean => {
    const entity = towerEntitiesById.get(towerId);
    if (!entity) return false;
    return entity.targetFor(Targeting) !== undefined;
  },

  /**
   * Toggles the `IsSelectedTower` tag: selecting a tower deselects the
   * previously selected one; passing `null` clears the selection. The GUI
   * then reads the selection via `useQueryFirst(IsTower, IsSelectedTower)`
   * instead of a `Tower` object copy in the game store.
   */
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

  /**
   * The tower's effective (relay-buff-adjusted) combat stats. The
   * RelayBuffSystem recomputes `TowerEffectiveStats` when the tower set
   * changes; the combat system reads it directly.
   */
  getEffectiveStats: (towerId: number): { damage: number; range: number } => {
    const entity = towerEntitiesById.get(towerId);
    if (!entity) return { damage: 0, range: 0 };
    const stats = entity.get(TowerEffectiveStats);
    if (!stats) return { damage: 0, range: 0 };
    return { damage: stats.damage, range: stats.range };
  },

  /** Updates the tower's targeting strategy (the tower info panel's selector). */
  updateTowerTargeting: (towerId: number, targeting: TowerTargeting): void => {
    const entity = towerEntitiesById.get(towerId);
    if (!entity) return;
    entity.set(TowerTargetingTrait, { value: targeting });
  },
}));

export type TowerActions = ReturnType<typeof towerActions>;
