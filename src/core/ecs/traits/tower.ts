import { relation, trait, type Entity, type TraitRecord } from "koota";
import type { Object3D } from "three";

import type {
  Tower,
  TowerConfig,
  TowerTargeting as TowerTargetingValue,
  TowerType,
} from "../../types/game";
import { Position } from "./position";
/** Tags a placed tower entity. */
export const IsTower = trait();

/**
 * Cold tower placement data (written once at spawn, changes only on re-spawn).
 * The world x/z live in the shared `Position` trait; the grid cell here is
 * what the placement occupancy and the relay adjacency math read.
 */
export type TowerGridData = {
  id: number;
  type: TowerType;
  gridX: number;
  gridZ: number;
};

export const TowerGrid = trait<TowerGridData>({
  id: 0,
  type: "basic",
  gridX: 0,
  gridZ: 0,
});

/**
 * Hot per-frame fire state, written by the combat system on every shot.
 * No React hook subscribes to it, so per-frame writes cost nothing in the
 * view layer (same split the enemy domain uses between EnemyState/EnemyMotion).
 */
export const TowerFireState = trait({ lastFireTime: 0 });
export type TowerFireStateData = TraitRecord<typeof TowerFireState>;

/**
 * The simulation-time stamp of the tower's last full target re-pick.
 * `-1` = never picked yet (the first aim pass runs the scan immediately).
 */
export const RepickTime = trait({ value: -1 });
export type RepickTimeData = TraitRecord<typeof RepickTime>;

/**
 * The enemy id the tower last fired at (the "focused" targeting strategy
 * keeps shooting it while it stays usable). `-1` = no record yet.
 */
export const LastTarget = trait({ id: -1 });
export type LastTargetData = TraitRecord<typeof LastTarget>;

/**
 * Logical turret yaw (radians about Y), eased toward the picked target by
 * the combat system. When the render layer has registered the live turret
 * node, the sim mirrors this onto the node; without a registered node this
 * trait is the only source of truth.
 */
export const TurretYaw = trait({ yaw: 0 });
export type TurretYawData = TraitRecord<typeof TurretYaw>;

/** Round-robin index into the muzzle offsets (the BRL's launcher tubes). */
export const MuzzleCursor = trait({ index: 0 });
export type MuzzleCursorData = TraitRecord<typeof MuzzleCursor>;

/** Per-tower firing cooldown (seconds between shots); defaults from the type's config. */
export const FireRate = trait({ value: 1 });
export type FireRateData = TraitRecord<typeof FireRate>;

/**
 * AoS reference to the turret's live Object3D node: the render layer writes
 * the node into this trait on model load (and `null` on unmount/fallback),
 * and the sim reads it for the aim mirror and the muzzle transform. With
 * this trait, sim and view share the world as the only communication
 * channel (no React callback bridge).
 */
export const TurretNodeRef = trait((): Object3D | null => null);
export type TurretNodeRefData = Object3D | null;

/**
 * Tag: the tower's placement drop is still in flight. A deploying tower is
 * inert — it neither fires nor tracks until the drop settles, when the view
 * removes the tag. The per-tick stale-map sweeps are gone: destroying the
 * entity is the cleanup (koota also cleans up the Targeting relation pairs
 * on either side's destruction).
 */
export const IsDeploying = trait();

/**
 * Tag: a tower placed in the current build phase (no active wave when it
 * was placed) and no wave has started since — such towers are fully
 * refundable. The wave system clears this tag via
 * `world.query(IsTower, PlacedBetweenWaves)` the moment a wave starts, so
 * later sells use the standard fraction.
 */
export const PlacedBetweenWaves = trait();

/**
 * Tag: the GUI-selected tower. Tower selection for the GUI is
 * `useQueryFirst(IsSelectedTower)` instead of a `Tower` object copy in the
 * game store; the editor and the game share this one tower model.
 */
export const IsSelectedTower = trait();

/**
 * Tag: the tower is inside a corrupter's field (a `CorrupterAura` on a
 * Corrupter enemy within its radius). A disabled tower neither fires nor
 * tracks targets until the corrupter leaves its field or dies. The
 * CorrupterAuraSystem is the sole owner of this tag — it adds it for every
 * tower inside a field and removes it the moment the tower leaves one.
 */
export const IsDisabled = trait();

/**
 * Exclusive relation: the enemy entity a tower currently has picked
 * (replaces the `cachedTargets` map). Koota keeps exclusive pairs clean in
 * both directions on entity destruction — no manual cleanup.
 */
export const Targeting = relation({ exclusive: true });

/**
 * SoA: the tower's targeting strategy. Mutable by the tower info panel
 * (the "focused" strategy reads `LastTarget`).
 */
export const TowerTargeting = trait({
  value: "nearest" as TowerTargetingValue,
});
export type TowerTargetingData = TraitRecord<typeof TowerTargeting>;

/**
 * Per-behavior traits: a "chain tower" is just an entity with
 * `ChainLightning` — new tower abilities (a buffing or marking tower) become
 * a trait + a system, with zero type-switching in the combat code.
 */

/** Chain lightning: max hops after the first hit and the per-hop damage falloff. */
export const ChainLightning = trait({
  maxChainHops: 3,
  chainDamageMultiplierPerHop: 0.85,
});
export type ChainLightningData = TraitRecord<typeof ChainLightning>;

/** Piercing beam: max enemies a beam can pass through. */
export const Piercing = trait({ maxPierce: 0 });
export type PiercingData = TraitRecord<typeof Piercing>;

/** Slow-on-hit: the slow multiplier and duration the tower's shots apply. */
export const SlowAffecting = trait({ amount: 0.7, duration: 3 });
export type SlowAffectingData = TraitRecord<typeof SlowAffecting>;

/** Area-of-effect blast radius. */
export const AoE = trait({ radius: 0 });
export type AoEData = TraitRecord<typeof AoE>;

/**
 * A relay buff source: the per-neighbor damage/range bonus fractions and the
 * diminishing factor (the RelayBuffSystem reads these to recompute
 * `TowerEffectiveStats`).
 */
export const RelayBuffSource = trait({
  damageFraction: 0,
  rangeFraction: 0,
  diminishingFactor: 0.5,
});
export type RelayBuffSourceData = TraitRecord<typeof RelayBuffSource>;

/**
 * SoA: the relay-buff-adjusted combat stats (damage and range), recomputed
 * by the RelayBuffSystem whenever the tower set changes (koota's query
 * add/remove events), so the combat system reads it directly instead of
 * re-scanning every frame (the old O(n²) `getEffectiveTowerCombatStats`
 * per tower per frame is gone).
 */
export const TowerEffectiveStats = trait({ damage: 0, range: 0 });
export type TowerEffectiveStatsData = TraitRecord<typeof TowerEffectiveStats>;

/**
 * Pure mapping from the ECS state to the domain `Tower` snapshot: merges the
 * game config for the tower's type with the instance's grid/position/fire
 * data, so view components keep consuming the same `Tower`-shaped object.
 */
export const toTowerSnapshot = (
  entity: Entity,
  towerTypes: Partial<Record<TowerType, TowerConfig>> | null | undefined
): Tower => {
  const grid = entity.get(TowerGrid);
  const position = entity.get(Position);
  const fire = entity.get(TowerFireState);
  const cfg = grid ? towerTypes?.[grid.type] : undefined;
  return {
    ...cfg,
    // The live strategy (the info panel's selector writes the trait, not the
    // config), so a mirror refresh keeps the player's pick.
    targeting: entity.get(TowerTargeting)?.value ?? cfg?.targeting,
    id: grid?.id ?? 0,
    type: grid?.type ?? "basic",
    gridX: grid?.gridX ?? 0,
    gridZ: grid?.gridZ ?? 0,
    x: position?.x ?? 0,
    z: position?.z ?? 0,
    lastFireTime: fire?.lastFireTime ?? 0,
    placedBetweenWaves: entity.has(PlacedBetweenWaves),
    disabled: entity.has(IsDisabled),
  } as Tower;
};
