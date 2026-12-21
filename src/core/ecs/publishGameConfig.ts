import type { World } from "koota";

import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  TowerConfig,
  TowerType,
} from "../types/game";
import {
  GameConfigEnemyTypes,
  GameConfigEnemyUpgrades,
  GameConfigScalars,
  GameConfigTowerTypes,
} from "./traits/gameConfig";

/** The config fields the simulation reads from the world (the same shape the
 *  game config's runtime slice carries — the game store and the level store's
 *  load both hold this shape once the config is loaded). */
export type GameConfigRuntimeData = {
  towerTypes: Record<TowerType, TowerConfig> | null;
  enemyTypes: Record<EnemyType, EnemyConfig> | null;
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null;
  tileSize: number;
  towerSellPriceMultiplier: number;
  towerHeight: number;
  fullRefund: boolean;
};

/** Registers the config traits on the world once (idempotent: koota no-ops a
 *  second `add`), so the `world.set` calls below have a store to write into. */
const ensureConfigTraits = (world: World): void => {
  world.add(
    GameConfigTowerTypes,
    GameConfigEnemyTypes,
    GameConfigEnemyUpgrades,
    GameConfigScalars
  );
};

/**
 * Publishes the game config's runtime-facing data onto the world so the
 * simulation reads it from there instead of the game store (the same
 * "world-as-truth" move the level's static data made with the `IsLevel`
 * entity). Called from the level store's `initializeLevelState` (the config
 * load is a session-level precondition of every level load) and by the test
 * fixtures, which pass the config they seeded into the store.
 *
 * The game store stays the config's owner (the view layer reads it for the
 * shop, the almanac, the editor); this is a mirror for the simulation's
 * reads. The config is a parameter (not a `useGameStore.getState()` read) so
 * the ECS core stays free of zustand imports — the caller owns the projection.
 *
 * Every trait is AoS (a callback trait, a fresh value per world), so
 * `world.set` hands the trait the value to hold.
 */
export const publishGameConfigToWorld = (
  world: World,
  config: GameConfigRuntimeData
): void => {
  ensureConfigTraits(world);
  world.set(GameConfigTowerTypes, config.towerTypes);
  world.set(GameConfigEnemyTypes, config.enemyTypes);
  world.set(GameConfigEnemyUpgrades, config.enemyUpgrades);
  world.set(GameConfigScalars, {
    tileSize: config.tileSize,
    towerSellPriceMultiplier: config.towerSellPriceMultiplier,
    towerHeight: config.towerHeight,
    fullRefund: config.fullRefund,
  });
};
