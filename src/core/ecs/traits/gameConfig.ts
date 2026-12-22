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
 * The game config's runtime-facing data, published onto the world (it is loaded
 * once per session, so it lives on `world.set`, not on the `IsLevel` entity).
 * `null` means "not loaded yet"; systems treat a null map as an empty one. AoS
 * (callback) traits because the records are nested objects — systems read the live
 * reference and must not retain it across ticks.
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

/** The game config's scalar runtime values. */
export const GameConfigScalars = trait({
  tileSize: 0,
  towerSellPriceMultiplier: 0,
  towerHeight: 0,
  /** Hard sets this false; the sell action reads it from the world. */
  fullRefund: true,
});
export type GameConfigScalarsData = {
  tileSize: number;
  towerSellPriceMultiplier: number;
  towerHeight: number;
  fullRefund: boolean;
};
