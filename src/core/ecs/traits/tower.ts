import { relation, trait, type Entity, type TraitRecord } from "koota";
import type { Object3D } from "three";

import type {
  Tower,
  TowerConfig,
  TowerTargeting as TowerTargetingValue,
  TowerType,
} from "../../types/game";
import { Position } from "./position";
export const IsTower = trait();

/**
 * Cold placement data (written once at spawn). The world x/z live in the
 * shared `Position` trait; the grid cell here is what placement occupancy and
 * relay adjacency math read.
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
 * Hot per-frame fire state; no React hook subscribes, so writes are view-free.
 */
export const TowerFireState = trait({ lastFireTime: 0 });
export type TowerFireStateData = TraitRecord<typeof TowerFireState>;

// Last full target re-pick; `-1` = never picked.
export const RepickTime = trait({ value: -1 });
export type RepickTimeData = TraitRecord<typeof RepickTime>;

// Last-fired enemy id ("focused" keeps shooting while usable); `-1` = none.
export const LastTarget = trait({ id: -1 });
export type LastTargetData = TraitRecord<typeof LastTarget>;

/**
 * Logical turret yaw (radians about Y), eased by the combat system.
 */
export const TurretYaw = trait({ yaw: 0 });
export type TurretYawData = TraitRecord<typeof TurretYaw>;

export const MuzzleCursor = trait({ index: 0 });
export type MuzzleCursorData = TraitRecord<typeof MuzzleCursor>;

export const FireRate = trait({ value: 1 });
export type FireRateData = TraitRecord<typeof FireRate>;

/**
 * The turret's live Object3D node (`null` when unregistered).
 */
export const TurretNodeRef = trait((): Object3D | null => null);
export type TurretNodeRefData = Object3D | null;

/**
 * Placement drop in flight: a deploying tower is inert until it settles.
 */
export const IsDeploying = trait();

/**
 * Placed during the build phase with no wave started since — fully refundable;
 * the wave system clears the tag the moment a wave starts.
 */
export const PlacedBetweenWaves = trait();

/**
 * The GUI-selected tower: `useQueryFirst(IsSelectedTower)` is the source.
 */
export const IsSelectedTower = trait();

/**
 * Inside a corrupter's field: neither fires nor tracks until it leaves or dies.
 */
export const IsDisabled = trait();

/**
 * Exclusive relation: the picked enemy; Koota cleans it up on destruction.
 */
export const Targeting = relation({ exclusive: true });

// Targeting strategy (mutable via the info panel).
export const TowerTargeting = trait({
  value: "nearest" as TowerTargetingValue,
});
export type TowerTargetingData = TraitRecord<typeof TowerTargeting>;

// Per-behavior traits: a "chain tower" is just an entity with `ChainLightning`.

export const ChainLightning = trait({
  maxChainHops: 3,
  chainDamageMultiplierPerHop: 0.85,
});
export type ChainLightningData = TraitRecord<typeof ChainLightning>;

export const Piercing = trait({ maxPierce: 0 });
export type PiercingData = TraitRecord<typeof Piercing>;

export const SlowAffecting = trait({ amount: 0.7, duration: 3 });
export type SlowAffectingData = TraitRecord<typeof SlowAffecting>;

export const AoE = trait({ radius: 0 });
export type AoEData = TraitRecord<typeof AoE>;

/**
 * A relay buff source: per-neighbor bonus fractions and the diminishing factor.
 */
export const RelayBuffSource = trait({
  damageFraction: 0,
  rangeFraction: 0,
  diminishingFactor: 0.5,
});
export type RelayBuffSourceData = TraitRecord<typeof RelayBuffSource>;

/**
 * Relay-buff-adjusted combat stats, recomputed on tower-set changes.
 */
export const TowerEffectiveStats = trait({ damage: 0, range: 0 });
export type TowerEffectiveStatsData = TraitRecord<typeof TowerEffectiveStats>;

// Pure mapping from ECS state to the domain `Tower` snapshot.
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
    // The info panel writes the trait, so a mirror refresh keeps the pick.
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
