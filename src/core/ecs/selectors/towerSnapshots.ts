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
 * Builds the live `Tower` snapshot array from the world's tower entities:
 * the view layer's placement checks, the relay-buff previews and the wave
 * system's tower-type checks all read this instead of a store array.
 *
 * Per-tower fields (id, type, gridX/gridZ, x/z, lastFireTime,
 * `placedBetweenWaves`) come from the traits; the static config fields come
 * from the game config for the tower's type (the same merge
 * `toTowerSnapshot` performs per entity).
 */
export const getTowersFromWorld = (world: World): Tower[] => {
  // The tower catalog is the game config, published on the world (the sim
  // reads it from there instead of the game store).
  const towerTypes = world.get(GameConfigTowerTypes) ?? null;
  const towers: Tower[] = [];
  world
    .query(IsTower, TowerGrid, Position, TowerFireState)
    .readEach((_data, entity) => {
      towers.push(toTowerSnapshot(entity, towerTypes));
    });
  return towers;
};
