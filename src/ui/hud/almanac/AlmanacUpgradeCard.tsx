import type { FC } from "react";
import { useTranslation } from "react-i18next";

import {
  UICard,
  UICardAction,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../../kit/UICard";
import { UITypography } from "../../kit/UITypography";
import { Icon, type IconName } from "../../kit/Icon";
import type {
  EnemyUpgradeId,
  EnemyUpgradeConfig,
} from "../../../game/types/game";

const ALMANAC_UPGRADE_ICONS: Record<EnemyUpgradeId, IconName> = {
  armored: "HeartPulse",
  swift: "Wind",
  slowResistance: "Zap",
  regenerating: "Heart",
  reinforcements: "Users",
  missingOut: "Ghost",
};

type AlmanacUpgradeCardProps = {
  upgradeConfig: EnemyUpgradeConfig;
};

export const AlmanacUpgradeCard: FC<AlmanacUpgradeCardProps> = ({
  upgradeConfig,
}) => {
  const { t } = useTranslation();
  const upgradeIcon = ALMANAC_UPGRADE_ICONS[upgradeConfig.id];

  return (
    <UICard className="relative ring-1 ring-primary/20">
      <UICardHeader className="py-0! border-b border-border relative">
        <UICardTitle className="absolute top-1 left-4 gap-2">
          <div
            className="relative flex items-center justify-center w-8 h-8 rounded-full text-white"
            style={{
              backgroundColor: upgradeConfig.indicatorColor,
              boxShadow: `0 0 12px ${upgradeConfig.indicatorColor}40`,
            }}
          >
            <Icon name={upgradeIcon} size={16} className="shrink-0" />
          </div>
          <UITypography variant="medium">
            {t(`enemyUpgrades.${upgradeConfig.id}.name`)}
          </UITypography>
        </UICardTitle>
        <UICardAction>
          <UITypography
            variant="small"
            className="mt-2 shrink-0 font-semibold text-green-400"
          >
            {t("almanac.upgrade.reward", {
              percent: Math.round(
                ((upgradeConfig.tiers[0].rewardMultiplier ?? 1) - 1) * 100
              ),
            })}
          </UITypography>
        </UICardAction>
      </UICardHeader>

      <UICardContent>
        <UICardDescription>
          {t(`enemyUpgrades.${upgradeConfig.id}.description`)}
        </UICardDescription>
      </UICardContent>
    </UICard>
  );
};
