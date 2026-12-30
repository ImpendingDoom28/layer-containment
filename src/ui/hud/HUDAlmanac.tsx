import { type FC, useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../kit/Icon";
import { UIButton } from "../kit/buttons/UIButton";
import { UITypography } from "../kit/UITypography";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../kit/UICard";
import {
  useSaveStore,
  discoveredEnemiesSelector,
} from "../../app/stores/useSaveStore";
import {
  enemyTypesSelector,
  enemyUpgradesSelector,
  towerTypesSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import type {
  EnemyConfig,
  EnemyType,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  TowerConfig,
  TowerType,
} from "../../game/types/game";
import { AlmanacEnemyCard } from "./almanac/AlmanacEnemyCard";
import { AlmanacTowerCard } from "./almanac/AlmanacTowerCard";
import { AlmanacUpgradeCard } from "./almanac/AlmanacUpgradeCard";
import {
  ALMANAC_PANEL_ID,
  AlmanacTabs,
  getAlmanacTabId,
  type AlmanacTab,
} from "./almanac/AlmanacTabs";

type HUDAlmanacProps = {
  onBack: () => void;
};

export const HUDAlmanac: FC<HUDAlmanacProps> = ({ onBack }) => {
  const { t } = useTranslation();
  const enemyTypes = useGameStore(enemyTypesSelector);
  const towerTypes = useGameStore(towerTypesSelector);
  const enemyUpgrades = useGameStore(enemyUpgradesSelector);
  const discoveredEnemies = useSaveStore(discoveredEnemiesSelector);
  const [activeTab, setActiveTab] = useState<AlmanacTab>("enemies");

  const enemyEntries = (
    enemyTypes ? (Object.entries(enemyTypes) as [EnemyType, EnemyConfig][]) : []
  ).sort((a, b) => a[0].localeCompare(b[0]));
  const towerEntries = (
    towerTypes ? (Object.entries(towerTypes) as [TowerType, TowerConfig][]) : []
  ).sort((a, b) => a[1].cost - b[1].cost);
  const upgradeEntries = (
    enemyUpgrades
      ? (Object.entries(enemyUpgrades) as [
          EnemyUpgradeId,
          EnemyUpgradeConfig,
        ][])
      : []
  ).sort((a, b) => a[1].displayRank - b[1].displayRank);

  const discoveryCount = discoveredEnemies.length;
  const totalCount = enemyEntries.length;

  const renderTabContent = () => {
    switch (activeTab) {
      case "towers":
        return (
          <>
            <div className="grid grid-cols-1 gap-4">
              {towerEntries.map(([type, config]) => (
                <AlmanacTowerCard key={type} towerConfig={config} />
              ))}
            </div>
            {towerEntries.length === 0 && (
              <div className="flex flex-col items-center justify-center flex-1 py-12 text-center">
                <UITypography variant="body" className="text-muted-foreground">
                  {t("almanac.noTowerData")}
                </UITypography>
              </div>
            )}
          </>
        );
      case "upgrades":
        return (
          <>
            <div className="grid grid-cols-1 gap-4">
              {upgradeEntries.map(([id, config]) => (
                <AlmanacUpgradeCard key={id} upgradeConfig={config} />
              ))}
            </div>
            {upgradeEntries.length === 0 && (
              <div className="flex flex-col items-center justify-center flex-1 py-12 text-center">
                <UITypography variant="body" className="text-muted-foreground">
                  {t("almanac.noUpgradeData")}
                </UITypography>
              </div>
            )}
          </>
        );
      case "enemies":
      default:
        return (
          <>
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full transition-all duration-500 bg-primary"
                  style={{
                    width: `${
                      totalCount > 0 ? (discoveryCount / totalCount) * 100 : 0
                    }%`,
                  }}
                />
              </div>
              <UITypography variant="small" className="w-full py-1 text-end">
                {t("almanac.discoveredCount", {
                  found: discoveryCount,
                  total: totalCount,
                })}
              </UITypography>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {enemyEntries.map(([type, config]) => (
                <AlmanacEnemyCard
                  key={type}
                  enemyConfig={config}
                  isDiscovered={discoveredEnemies.includes(type)}
                />
              ))}
            </div>

            {enemyEntries.length === 0 && (
              <div className="flex flex-col items-center justify-center flex-1 py-12 text-center">
                <UITypography variant="body" className="text-muted-foreground">
                  {t("almanac.noData")}
                </UITypography>
              </div>
            )}
          </>
        );
    }
  };

  return (
    <UICard className="h-full w-full bg-transparent">
      <UICardHeader>
        <UICardTitle>
          <UIButton onClick={onBack} variant="ghost" size="icon">
            <Icon name="ArrowLeft" />
          </UIButton>
          <UITypography variant="h4">{t("almanac.title")}</UITypography>
        </UICardTitle>
        <UICardDescription>{t("almanac.description")}</UICardDescription>
      </UICardHeader>

      <UICardContent className="min-h-0 flex-1 gap-4">
        <AlmanacTabs activeTab={activeTab} onChange={setActiveTab} />
        <div
          role="tabpanel"
          id={ALMANAC_PANEL_ID}
          aria-labelledby={getAlmanacTabId(activeTab)}
          className="min-h-0 flex-1 flex flex-col gap-4 overflow-y-auto pr-1"
        >
          {renderTabContent()}
        </div>
      </UICardContent>
    </UICard>
  );
};
