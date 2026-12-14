import { useMemo } from "react";
import { useQueryFirst, useTag, useTrait } from "koota/react";

import {
  IsDisabled,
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
 * `TowerTargeting` trait, when the wave system clears the
 * `PlacedBetweenWaves` tag (the sell price flips to the standard fraction),
 * and when the tower's `IsDisabled` tag flips (a corrupter's field), so the
 * panel's disabled read-out stays in sync.
 */
export const useSelectedTower = (): Tower | null => {
  const towerTypes = useGameStore(towerTypesSelector);
  const towerEntity = useQueryFirst(IsTower, IsSelectedTower);
  const targeting = useTrait(towerEntity, TowerTargeting);
  const placedBetweenWaves = useTag(towerEntity, PlacedBetweenWaves);
  const disabled = useTag(towerEntity, IsDisabled);
  return useMemo(
    () => (towerEntity ? toTowerSnapshot(towerEntity, towerTypes) : null),
    [towerEntity, towerTypes, targeting, placedBetweenWaves, disabled]
  );
};
