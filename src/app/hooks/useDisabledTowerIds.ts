import { useMemo } from "react";
import { useQuery } from "koota/react";

import { IsDisabled, IsTower, TowerGrid } from "../../game/ecs/traits/tower";

/** The ids of the towers a corrupter's field has disabled; kept out of
 * `useTowerSnapshots` so that query keeps the full tower roster. */
export const useDisabledTowerIds = (): Set<number> => {
  const disabledEntities = useQuery(IsTower, IsDisabled);
  return useMemo(() => {
    const set = new Set<number>();
    for (const entity of disabledEntities) {
      const grid = entity.get(TowerGrid);
      if (grid) set.add(grid.id);
    }
    return set;
  }, [disabledEntities]);
};
