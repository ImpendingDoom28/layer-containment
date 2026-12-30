import { FC } from "react";

import { Icon, type IconName } from "../kit/Icon";
import type { EnemyUpgradeId } from "../../game/types/game";

const UPGRADE_ICON_NAMES: Record<EnemyUpgradeId, IconName> = {
  armored: "Shield",
  swift: "Wind",
  slowResistance: "Zap",
  regenerating: "Heart",
  reinforcements: "Users",
  missingOut: "Ghost",
};

type UpgradeIconProps = {
  upgradeId: EnemyUpgradeId;
  className?: string;
  size?: number;
};

/**
 * Renders the muted variant. Callers needing another color use <Icon /> directly.
 */
export const UpgradeIcon: FC<UpgradeIconProps> = ({
  upgradeId,
  className,
  size,
}) => (
  <Icon
    name={UPGRADE_ICON_NAMES[upgradeId]}
    color="muted"
    size={size}
    className={className}
  />
);
