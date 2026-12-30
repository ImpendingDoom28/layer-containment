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
import type { EnemyConfig } from "../../../game/types/game";
import { EnemyModelPreview } from "../EnemyModelPreview";
import { AlmanacStatRow, PREVIEW_BOX_CLASSES } from "./AlmanacCardDetails";

type AlmanacEnemyCardProps = {
  enemyConfig: EnemyConfig;
  isDiscovered: boolean;
};

export const AlmanacEnemyCard: FC<AlmanacEnemyCardProps> = ({
  enemyConfig,
  isDiscovered,
}) => {
  const { t } = useTranslation();
  return (
    <UICard
      className={`relative ${
        isDiscovered
          ? "ring-1 ring-primary/30 gap-8"
          : "ring-1 ring-muted-foreground/20 italic"
      }`}
    >
      <UICardHeader
        className={`py-4! pb-0! has-data-[slot=card-action]:grid-cols-[auto_1fr_auto] grid-cols-[auto_1fr_auto] items-center gap-2 border-b border-border ${
          !isDiscovered ? "text-muted-foreground" : ""
        }`}
      >
        <div className={PREVIEW_BOX_CLASSES}>
          <EnemyModelPreview
            type={enemyConfig.id}
            isDiscovered={isDiscovered}
          />
        </div>
        <UICardTitle className="ml-18">
          <UITypography variant="medium">
            {isDiscovered
              ? t(`enemies.${enemyConfig.id}.name`)
              : t("almanac.undiscoveredName")}
          </UITypography>
        </UICardTitle>
        <UICardAction className="col-start-3 row-span-1 self-center">
          <div
            className={`px-2 py-0.5 text-xs rounded-t-xs ${
              isDiscovered
                ? "bg-green-500/20 text-green-400"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {isDiscovered ? t("almanac.discovered") : t("almanac.unknown")}
          </div>
        </UICardAction>
      </UICardHeader>

      <UICardContent>
        {isDiscovered ? (
          <>
            {enemyConfig.description && (
              <UICardDescription>
                {t(`enemies.${enemyConfig.id}.description`)}
              </UICardDescription>
            )}
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-2">
              <AlmanacStatRow
                icon="HeartPulse"
                iconColor="red"
                label={t("almanac.health")}
                value={enemyConfig.health}
              />
              <AlmanacStatRow
                icon="Gauge"
                iconColor="orange"
                label={t("almanac.speed")}
                value={enemyConfig.speed.toFixed(1)}
              />
              <AlmanacStatRow
                icon="Skull"
                iconColor="red3"
                label={t("almanac.baseDamage")}
                value={enemyConfig.healthLoss}
              />
              <AlmanacStatRow
                icon="DollarSign"
                iconColor="green"
                label={t("almanac.reward")}
                value={enemyConfig.reward}
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center text-center">
            <div className="mb-2 text-2xl opacity-30">👁️‍🗨️</div>
            <UITypography
              variant="small"
              className="italic text-muted-foreground"
            >
              {t("almanac.undiscovered")}
            </UITypography>
          </div>
        )}
      </UICardContent>
    </UICard>
  );
};
