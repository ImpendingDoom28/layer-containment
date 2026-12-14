import type { World } from "koota";

import {
  GameConfigEnemyTypes,
  GameConfigEnemyUpgrades,
  GameConfigScalars,
  GameConfigTowerTypes,
} from "./traits/gameConfig";
import { useGameStore } from "../stores/useGameStore";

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
 * load is a session-level precondition of every level load).
 *
 * The game store stays the config's owner (the view layer reads it for the
 * shop, the almanac, the editor); this is a mirror for the simulation's
 * reads. Every trait is AoS (a callback trait, a fresh value per world), so
 * `world.set` hands the trait the value to hold.
 */
export const publishGameConfigToWorld = (world: World): void => {
  ensureConfigTraits(world);
  const {
    towerTypes,
    enemyTypes,
    enemyUpgrades,
    tileSize,
    towerSellPriceMultiplier,
    towerHeight,
  } = useGameStore.getState();
  world.set(GameConfigTowerTypes, towerTypes);
  world.set(GameConfigEnemyTypes, enemyTypes);
  world.set(GameConfigEnemyUpgrades, enemyUpgrades);
  world.set(GameConfigScalars, {
    tileSize,
    towerSellPriceMultiplier,
    towerHeight,
  });
};
