import { useMemo } from "react";
import { useQuery, useTrait, useWorld } from "koota/react";

import {
  IsTower,
  TowerFireState,
  TowerGrid,
  toTowerSnapshot,
} from "../../game/ecs/traits/tower";
import { Position } from "../../game/ecs/traits/position";
import { GameConfigTowerTypes } from "../../game/ecs/traits/gameConfig";
import type { Tower } from "../../game/types/game";
import { useDisabledTowerIds } from "./useDisabledTowerIds";

/**
 * Live `Tower` snapshots read straight from the world; re-renders on tower-set
 * changes or `IsDisabled` flips, never on per-shot `TowerFireState` writes.
 */
export const useTowerSnapshots = (): Tower[] => {
  // The catalog is published on the world; `useTrait` re-renders on a config load.
  const world = useWorld();
  const towerTypes = useTrait(world, GameConfigTowerTypes);
  const towerEntities = useQuery(IsTower, TowerGrid, Position, TowerFireState);
  // The roster query doesn't carry `IsDisabled`, so the disabled-set identity
  // is what invalidates the snapshot on a flip.
  const disabledTowerIds = useDisabledTowerIds();
  return useMemo(
    () => towerEntities.map((entity) => toTowerSnapshot(entity, towerTypes)),
    [towerEntities, towerTypes, disabledTowerIds]
  );
};
