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
import { useDisabledTowerIds } from "./useDisabledTowerIds";

/**
 * The live `Tower` snapshots of all placed towers, read straight from the
 * world (the world is the single source of truth — there is no store mirror).
 *
 * Re-renders when the tower set changes (spawn/sell/level load) or when a
 * tower's `IsDisabled` state flips (the CorrupterAuraSystem's field), never on
 * the per-shot `TowerFireState` writes, so the cost is a re-snapshot of the
 * (small) tower list on placement events and aura changes.
 */
export const useTowerSnapshots = (): Tower[] => {
  const towerTypes = useGameStore(towerTypesSelector);
  const towerEntities = useQuery(IsTower, TowerGrid, Position, TowerFireState);
  // The roster query above does not carry `IsDisabled` (its membership is the
  // whole tower set, not the disabled subset), so its memo would not re-run
  // when a tower is disabled/re-enabled. The disabled-set identity changes on
  // that flip, which is what invalidates the snapshot (toTowerSnapshot reads
  // the tag fresh on every recompute).
  const disabledTowerIds = useDisabledTowerIds();
  return useMemo(
    () => towerEntities.map((entity) => toTowerSnapshot(entity, towerTypes)),
    [towerEntities, towerTypes, disabledTowerIds]
  );
};
