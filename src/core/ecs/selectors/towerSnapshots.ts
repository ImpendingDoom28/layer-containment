import type { World } from "koota";

import {
  IsTower,
  TowerFireState,
  TowerGrid,
  toTowerSnapshot,
} from "../traits/tower";
import { Position } from "../traits/position";
import { GameConfigTowerTypes } from "../traits/gameConfig";
import type { Tower } from "../../types/game";

/**
 * Builds the live `Tower` snapshot array from the world's tower entities.
 * Per-tower fields come from the traits; config fields from the game config.
 */
export const getTowersFromWorld = (world: World): Tower[] => {
  const towerTypes = world.get(GameConfigTowerTypes) ?? null;
  const towers: Tower[] = [];
  world
    .query(IsTower, TowerGrid, Position, TowerFireState)
    .readEach((_data, entity) => {
      towers.push(toTowerSnapshot(entity, towerTypes));
    });
  return towers;
};
