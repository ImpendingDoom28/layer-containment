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

/** The config fields the simulation reads from the world. */
export type GameConfigRuntimeData = {
  towerTypes: Record<TowerType, TowerConfig> | null;
  enemyTypes: Record<EnemyType, EnemyConfig> | null;
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null;
  tileSize: number;
  towerSellPriceMultiplier: number;
  towerHeight: number;
  fullRefund: boolean;
};

/** Registers the config traits on the world once (idempotent). */
const ensureConfigTraits = (world: World): void => {
  world.add(
    GameConfigTowerTypes,
    GameConfigEnemyTypes,
    GameConfigEnemyUpgrades,
    GameConfigScalars
  );
};

/** Publishes the game config's runtime data onto the world so the simulation
 * reads it from there instead of the game store. The config is a parameter so
 * the ECS core stays free of zustand imports. */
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
