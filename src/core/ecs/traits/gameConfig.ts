import { trait } from "koota";

import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  TowerConfig,
  TowerType,
} from "../../types/game";

/**
 * The game config's runtime-facing data, published onto the world so the
 * simulation reads it from there instead of the game store: the config is
 * loaded once per session (not per level), so it lives on the world itself
 * (`world.set`) rather than on the `IsLevel` entity.
 *
 * `null` members mean "not loaded yet" (the store's pre-load state); the
 * systems treat a null map as an empty one. AoS (callback) traits because
 * the records are nested objects — systems read the live reference and must
 * not retain it across ticks.
 */
export type GameConfigTowerTypes = Record<TowerType, TowerConfig> | null;
export type GameConfigEnemyTypes = Record<EnemyType, EnemyConfig> | null;
export type GameConfigEnemyUpgrades =
  | Record<EnemyUpgradeId, EnemyUpgradeConfig>
  | null;

export const GameConfigTowerTypes = trait(
  (): GameConfigTowerTypes => null
);
export const GameConfigEnemyTypes = trait(
  (): GameConfigEnemyTypes => null
);
export const GameConfigEnemyUpgrades = trait(
  (): GameConfigEnemyUpgrades => null
);

/**
 * SoA: the game config's scalar runtime values (the ones the simulation and
 * the placement math need: world scale and the sell-price multiplier).
 */
export const GameConfigScalars = trait({
  tileSize: 0,
  towerSellPriceMultiplier: 0,
  towerHeight: 0,
});
export type GameConfigScalarsData = {
  tileSize: number;
  towerSellPriceMultiplier: number;
  towerHeight: number;
};
