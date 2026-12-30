import { FC, memo, useMemo } from "react";

import {
  enemyUpgradesSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import type { EnemyUpgradeStack } from "../../../core/types/game";
import { buildEffectLayout } from "./upgradeLayout";
import { GhostVeil } from "./GhostVeil";
import { RegenerationEffect } from "./RegenerationEffect";
import { ResistanceGlow } from "./ResistanceGlow";
import { ArmorPlates } from "./ArmorPlates";
import { SpeedStraps } from "./SpeedStraps";

type UpgradeEffectProps = {
  enemySize: number;
  upgradeStacks: EnemyUpgradeStack[];
};

/**
 * Physical upgrade visuals anchored to the enemy (no floating icons): shield
 * plates (Armored), a glow shell (Unstoppable), a ground ring with a rising
 * glow-point stream (Regenerating), trailing speed straps (Swift), and an
 * animated ghost veil (Missing Out).
 */
export const UpgradeEffect: FC<UpgradeEffectProps> = memo(
  ({ enemySize, upgradeStacks }) => {
    const enemyUpgrades = useGameStore(enemyUpgradesSelector);
    const layout = useMemo(
      () => buildEffectLayout(upgradeStacks, enemyUpgrades),
      [upgradeStacks, enemyUpgrades]
    );

    if (upgradeStacks.length === 0) return null;

    return (
      <group>
        {/* The parent enemy group is oriented along the path (local +x =
            travel direction): shields in front (+x), straps trailing (-x),
            offsets baked into the merged geometries. */}
        {(layout.hasShield || layout.hasSwift) && (
          <group>
            {layout.hasShield && (
              <ArmorPlates enemySize={enemySize} layout={layout} />
            )}
            {layout.hasSwift && (
              <SpeedStraps enemySize={enemySize} layout={layout} />
            )}
          </group>
        )}
        {layout.hasGlow && (
          <ResistanceGlow enemySize={enemySize} layout={layout} />
        )}
        {layout.hasMissingOut && (
          <GhostVeil enemySize={enemySize} layout={layout} />
        )}
        {layout.hasRegen && (
          <RegenerationEffect enemySize={enemySize} layout={layout} />
        )}
      </group>
    );
  }
);

UpgradeEffect.displayName = "UpgradeEffect";
