import { useMemo } from "react";
import { useQuery } from "koota/react";

import { IsDisabled, IsTower, TowerGrid } from "../ecs/traits/tower";

/**
 * The ids of the towers a corrupter's field has disabled (the `IsDisabled`
 * tag, owned by the `CorrupterAuraSystem`). The render layer observes the tag
 * through this query and re-renders on membership change, so a tower dims and
 * starts discharging the frame it enters the field. Kept out of
 * `useTowerSnapshots` so that query does not filter out disabled towers
 * (its membership is the tower roster, not the disabled subset).
 */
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
