import { useMemo } from "react";
import { useQueryFirst, useTag, useTrait } from "koota/react";

import {
  IsDisabled,
  IsSelectedTower,
  IsTower,
  PlacedBetweenWaves,
  TowerTargeting,
  toTowerSnapshot,
} from "../../game/ecs/traits/tower";
import { towerTypesSelector, useGameStore } from "../stores/useGameStore";
import type { Tower } from "../../game/types/game";

/**
 * The GUI-selected tower, read straight from the world (the `IsSelectedTower`
 * tag is the single source of truth). Re-derives when the selection moves or
 * the targeting/placed-between-waves/disabled traits flip.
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
