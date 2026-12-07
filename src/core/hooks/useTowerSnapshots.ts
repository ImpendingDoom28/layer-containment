import { useMemo } from "react";
import { useQuery } from "koota/react";

import {
  IsTower,
  TowerFireState,
  TowerGrid,
  toTowerSnapshot,
} from "../ecs/traits/tower";
import { Position } from "../ecs/traits/position";
import { towerTypesSelector, useGameStore } from "../stores/useGameStore";
import type { Tower } from "../types/game";

/**
 * The live `Tower` snapshots of all placed towers, read straight from the
 * world (the world is the single source of truth — there is no store mirror).
 *
 * Re-renders only when the tower set changes (spawn/sell/level load), never
 * on the per-shot `TowerFireState` writes, so the cost is a re-snapshot of
 * the (small) tower list on placement events.
 */
export const useTowerSnapshots = (): Tower[] => {
  const towerTypes = useGameStore(towerTypesSelector);
  const towerEntities = useQuery(IsTower, TowerGrid, Position, TowerFireState);
  return useMemo(
    () => towerEntities.map((entity) => toTowerSnapshot(entity, towerTypes)),
    [towerEntities, towerTypes]
  );
};
