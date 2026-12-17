import { useCallback } from "react";
import { useActions } from "koota/react";

import type { EnemyUpgradeId } from "../types/game";
import { upgradeActions } from "../ecs/actions/upgradeActions";

export const useUpgradesSystem = () => {
  // The pick lands on the run's `UpgradeStack` (the world is the source of
  // truth); the gate's open/close state lives in the upgrade panel (it is a
  // view concern driven by the `UPGRADE_GATE_OPENED` bus event).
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
