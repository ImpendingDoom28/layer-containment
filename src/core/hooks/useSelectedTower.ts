import { useMemo } from "react";
import { useQueryFirst, useTag, useTrait } from "koota/react";

import {
  IsSelectedTower,
  IsTower,
  PlacedBetweenWaves,
  TowerTargeting,
  toTowerSnapshot,
} from "../ecs/traits/tower";
import { towerTypesSelector, useGameStore } from "../stores/useGameStore";
import type { Tower } from "../types/game";

/**
 * The GUI-selected tower, read straight from the world: the `IsSelectedTower`
 * tag (written by `towerActions.selectTower`) is the selection's single source
 * of truth — no `Tower` copy in the game store.
 *
 * The snapshot re-derives when the selection moves (the tag changes the
 * query's membership), when the info panel's targeting selector changes the
 * `TowerTargeting` trait, and when the wave system clears the
 * `PlacedBetweenWaves` tag (the sell price flips to the standard fraction).
 */
export const useSelectedTower = (): Tower | null => {
  const towerTypes = useGameStore(towerTypesSelector);
  const towerEntity = useQueryFirst(IsTower, IsSelectedTower);
  const targeting = useTrait(towerEntity, TowerTargeting);
  const placedBetweenWaves = useTag(towerEntity, PlacedBetweenWaves);
  return useMemo(
    () => (towerEntity ? toTowerSnapshot(towerEntity, towerTypes) : null),
    [towerEntity, towerTypes, targeting, placedBetweenWaves]
  );
};
