import { useCallback } from "react";
import { useActions } from "koota/react";

import type { EnemyUpgradeId } from "../types/game";
import { upgradeActions } from "../ecs/actions/upgradeActions";

export const useUpgradesSystem = () => {
  const { pickUpgrade } = useActions(upgradeActions);

  const onEnemyUpgradePick = useCallback(
    (id: EnemyUpgradeId) => {
      pickUpgrade(id);
    },
    [pickUpgrade]
  );

  return {
    onEnemyUpgradePick,
  };
};
