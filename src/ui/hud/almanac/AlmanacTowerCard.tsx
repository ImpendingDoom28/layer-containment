import type { FC, ReactNode } from "react";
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
import type { IconName } from "../../kit/Icon";
import { UIMoney } from "../../kit/UIMoney";
import type { TowerType, TowerConfig } from "../../../game/types/game";
import { TowerModelPreview } from "../TowerModelPreview";
import { AlmanacStatRow, PREVIEW_BOX_CLASSES } from "./AlmanacCardDetails";

type AlmanacStatEntry = {
  label: string;
  value: ReactNode;
};

const ALMANAC_TOWER_ICONS: Record<TowerType, IconName> = {
  basic: "Crosshair",
  slow: "Snowflake",
  brl: "Rocket",
  laser: "Radar",
  relay: "Radio",
  chain: "Zap",
  sniper: "Target",
};

type TowerStatBuilder = (
  towerConfig: TowerConfig,
  t: ReturnType<typeof useTranslation>["t"]
) => AlmanacStatEntry[];

const getTowerStatEntries: TowerStatBuilder = (towerConfig, t) => {
  const entries: AlmanacStatEntry[] = [];
  const addEntry = (label: string, value: ReactNode) => {
    if (value !== "" && value !== undefined) {
      entries.push({ label, value });
    }
  };

  // Non-attacking towers (e.g. the relay) have zero damage/range and a
  // meaningless fire rate/targeting, so their attack-only rows are omitted.
  const attacks = towerConfig.damage > 0;
  if (attacks) {
    addEntry(t("almanac.tower.damage"), towerConfig.damage.toFixed(1));
    addEntry(t("almanac.tower.range"), towerConfig.range.toFixed(1));
    addEntry(
      t("almanac.tower.fireRate"),
      `${towerConfig.fireRate.toFixed(1)}s`
    );
    addEntry(
      t("almanac.tower.targeting.label"),
      t(`almanac.tower.targeting.${towerConfig.targeting}`)
    );
  }
  if (towerConfig.slowAmount !== undefined) {
    addEntry(
      t("almanac.tower.slow"),
      `${Math.round(towerConfig.slowAmount * 100)}% / ${
        towerConfig.slowDuration ?? 0
      }s`
    );
  }
  if (towerConfig.aoeRadius !== undefined) {
    addEntry(t("almanac.tower.aoe"), towerConfig.aoeRadius.toFixed(1));
  }
  if (towerConfig.maxPierce !== undefined) {
    addEntry(t("almanac.tower.pierce"), towerConfig.maxPierce);
  }
  if (towerConfig.relayNeighborDamageBonusFraction !== undefined) {
    addEntry(
      t("almanac.tower.neighborBuff"),
      `+${Math.round(towerConfig.relayNeighborDamageBonusFraction * 100)}% / +${Math.round(
        (towerConfig.relayNeighborRangeBonusFraction ?? 0) * 100
      )}%`
    );
  }
  if (towerConfig.maxChainHops !== undefined) {
    addEntry(
      t("almanac.tower.chain"),
      `${towerConfig.maxChainHops} (-${Math.round(
        (1 - (towerConfig.chainDamageMultiplierPerHop ?? 1)) * 100
      )}%/hop)`
    );
  }

  return entries;
};

type AlmanacTowerCardProps = {
  towerConfig: TowerConfig;
};

export const AlmanacTowerCard: FC<AlmanacTowerCardProps> = ({
  towerConfig,
}) => {
  const { t } = useTranslation();
  const towerIcon = ALMANAC_TOWER_ICONS[towerConfig.id];
  const statEntries = getTowerStatEntries(towerConfig, t);

  return (
    <UICard className="relative ring-1 ring-primary/20 gap-8">
      <UICardHeader className="py-4! pb-0! has-data-[slot=card-action]:grid-cols-[auto_1fr_auto] grid-cols-[auto_1fr_auto] items-center gap-2 border-b border-border">
        <div className={PREVIEW_BOX_CLASSES}>
          <TowerModelPreview model={towerConfig.model} />
        </div>
        <UICardTitle className="ml-18">
          <UITypography variant="medium">
            {t(`towers.${towerConfig.id}.name`)}
          </UITypography>
        </UICardTitle>
        <UICardAction className="col-start-3 row-span-1 self-center">
          <UIMoney
            money={towerConfig.cost}
            variant="medium"
            iconSize={12}
            className="shrink-0"
          />
        </UICardAction>
      </UICardHeader>

      <UICardContent>
        <UICardDescription>
          {t(`towers.${towerConfig.id}.description`)}
        </UICardDescription>
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-2">
          {statEntries.map((entry) => (
            <AlmanacStatRow
              key={entry.label}
              icon={towerIcon}
              iconColor="primary70"
              label={entry.label}
              value={entry.value}
            />
          ))}
        </div>
      </UICardContent>
    </UICard>
  );
};
