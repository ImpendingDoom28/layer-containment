import { FC, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { EnemyType, TowerType } from "../../core/types/game";
import type { RunStatsSnapshot } from "../../core/ecs/selectors/runStats";
import type { QuestConfig, QuestCounters } from "../../core/types/quests";
import {
  enemyUpgradesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  getStackTierForEnemy,
  getUniqueUpgradeIdsInStackOrder,
} from "../../utils/enemyUpgradeTierEffects";
import { Icon } from "../ui/Icon";
import { UIButton } from "../ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../ui/UICard";
import { UIMoney } from "../ui/UIMoney";
import { UITable, UITableCell, UITableRow } from "../ui/UITable";
import { UITypography } from "../ui/UITypography";
import { EnemyUpgradeRow } from "./EnemyUpgradeRow";
import { QuestList } from "./HUDQuests";
import { formatDamage, getTowerKills } from "./runStatsFormat";

export type RunDetailsProps = {
  stats: RunStatsSnapshot;
  money: number;
  currentWave: number;
  totalWaves: number;
  quests: QuestConfig[];
  counters: QuestCounters;
  /** When set, a back button is shown in the header (side-panel use). */
  onBack?: () => void;
};

/**
 * The "additional data" place: the full, expanded statistics of a run. Shared
 * by the win screen (frozen snapshot) and any menu that opens it mid-run
 * (live read). Everything is derived from the run-stats snapshot plus the
 * upgrade stack on the run entity.
 */
export const HUDRunDetails: FC<RunDetailsProps> = ({
  stats,
  money,
  currentWave,
  totalWaves,
  quests,
  counters,
  onBack,
}) => {
  const { t } = useTranslation();
  const enemyUpgrades = useGameStore(enemyUpgradesSelector);

  // The frozen win-screen view must keep its upgrade definitions even after the
  // store resets `enemyUpgrades` to null on the way back to the main menu, so
  // remember the last valid definitions until this panel unmounts. The live
  // game-menu view always sees the current config.
  const lastKnownUpgrades = useRef(enemyUpgrades);
  if (enemyUpgrades) {
    lastKnownUpgrades.current = enemyUpgrades;
  }
  const resolvedUpgrades = enemyUpgrades ?? lastKnownUpgrades.current;

  const upgradeEntries = useMemo(() => {
    if (!resolvedUpgrades) return [];
    return getUniqueUpgradeIdsInStackOrder(stats.upgradeStack)
      .map((upgradeId) => ({
        upgrade: resolvedUpgrades[upgradeId],
        stackTier: getStackTierForEnemy(upgradeId, stats.upgradeStack),
      }))
      .filter((entry) => entry.upgrade !== undefined);
  }, [resolvedUpgrades, stats.upgradeStack]);

  // Aggregate kills per enemy type across every tower, for the "kills by
  // enemy" breakdown the win screen's compact table does not show.
  const killsByEnemy = useMemo(() => {
    const totals: Partial<Record<EnemyType, number>> = {};
    for (const byEnemy of Object.values(stats.killsByTowerType)) {
      for (const [enemyType, count] of Object.entries(byEnemy ?? {})) {
        totals[enemyType as EnemyType] =
          (totals[enemyType as EnemyType] ?? 0) + (count ?? 0);
      }
    }
    return totals;
  }, [stats.killsByTowerType]);

  // Tower rows ordered by kills (most active first); enemy rows by kills too,
  // so the "additional data" reads as a ranked list without needing the config.
  // Enumerate the union of the damage, spend, and kill-map keys: a tower bought
  // before it attacks (or a Relay tower) has spend but no damage key, and its
  // cost is already in the aggregate spend, so it must still get a row.
  const activeTowerTypes = useMemo(() => {
    const towerTypeKeys = new Set<TowerType>([
      ...Object.keys(stats.damageByTowerType),
      ...Object.keys(stats.spendByTowerType),
      ...Object.keys(stats.killsByTowerType),
    ] as TowerType[]);
    return [...towerTypeKeys]
      .filter(
        (towerType) =>
          (stats.damageByTowerType[towerType] ?? 0) > 0 ||
          (stats.spendByTowerType[towerType] ?? 0) > 0 ||
          getTowerKills(stats, towerType) > 0
      )
      .sort(
        (a, b) => getTowerKills(stats, b) - getTowerKills(stats, a)
      );
  }, [stats]);

  const activeEnemyTypes = useMemo(
    () =>
      (Object.keys(killsByEnemy) as EnemyType[]).sort(
        (a, b) => (killsByEnemy[b] ?? 0) - (killsByEnemy[a] ?? 0)
      ),
    [killsByEnemy]
  );

  const totalDamage = Object.values(stats.damageByTowerType).reduce(
    (sum, value) => sum + (value ?? 0),
    0
  );
  const totalSpend = Object.values(stats.spendByTowerType).reduce(
    (sum, value) => sum + (value ?? 0),
    0
  );

  return (
    <UICard className="h-full w-full bg-transparent" data-testid="run-details">
      <UICardHeader>
        <UICardTitle>
          {onBack && (
            <UIButton onClick={onBack} variant="ghost" size="icon" aria-label={t("common.back")}>
              <Icon name="ArrowLeft" />
            </UIButton>
          )}
          <UITypography variant="h4">{t("runDetails.title")}</UITypography>
        </UICardTitle>
        <UICardDescription>{t("runDetails.description")}</UICardDescription>
      </UICardHeader>

      <UICardContent className="min-h-0 flex-1 gap-6 overflow-y-auto pr-1">
        {/* Summary chips — self-contained so the panel reads on its own when
            opened from a menu mid-run. */}
        <div className="flex flex-row flex-wrap items-center justify-center gap-6">
          <div className="text-center">
            <UITypography variant="small" className="text-muted-foreground">
              {t("gameOver.finalMoney")}
            </UITypography>
            <div className="flex items-center justify-center">
              <UIMoney money={money} variant="h3" iconSize={20} />
            </div>
          </div>
          <div className="text-center">
            <UITypography variant="small" className="text-muted-foreground">
              {t("gameOver.totalEarned")}
            </UITypography>
            <div className="flex items-center justify-center">
              <UIMoney money={stats.totalEarned} variant="h3" iconSize={20} />
            </div>
          </div>
          <div className="text-center">
            <UITypography variant="small" className="text-muted-foreground">
              {t("gameOver.enemiesKilled")}
            </UITypography>
            <UITypography variant="h3">{stats.totalKills}</UITypography>
          </div>
          <div className="text-center">
            <UITypography variant="small" className="text-muted-foreground">
              {t("gameOver.wavesSurvived")}
            </UITypography>
            <UITypography variant="h3">
              {currentWave} / {totalWaves}
            </UITypography>
          </div>
        </div>

        {/* Quests from the same snapshot the win screen uses. */}
        <QuestList quests={quests} counters={counters} />

        {/* Per-tower breakdown — damage, spend, and kills with the per-enemy
            split each tower contributed. */}
        {activeTowerTypes.length > 0 && (
          <section className="flex flex-col gap-2">
            <UITypography variant="small" className="tracking-wider text-muted-foreground">
              {t("runDetails.byTower")}
            </UITypography>
            <div className="h-px w-full bg-white/20" />
            <div className="overflow-x-auto">
              <UITable
                className="text-sm"
                headers={[
                  t("gameOver.statTowerType"),
                  t("gameOver.statDamage"),
                  t("gameOver.statSpent"),
                  t("gameOver.statKills"),
                ]}
              >
                {activeTowerTypes.map((towerType) => {
                  const killsByEnemyForTower =
                    stats.killsByTowerType[towerType] ?? {};
                  const breakdown = (
                    Object.keys(killsByEnemyForTower) as EnemyType[]
                  )
                    .filter(
                      (enemyType) =>
                        (killsByEnemyForTower[enemyType] ?? 0) > 0
                    )
                    .sort(
                      (a, b) =>
                        (killsByEnemyForTower[b] ?? 0) -
                        (killsByEnemyForTower[a] ?? 0)
                    )
                    .map(
                      (enemyType) =>
                        `${t(`enemies.${enemyType}.name`)} ×${
                          killsByEnemyForTower[enemyType]
                        }`
                    )
                    .join(" · ");

                  return (
                    <UITableRow
                      key={towerType}
                      className="border-t border-white/10"
                    >
                      <UITableCell>{t(`towers.${towerType}.name`)}</UITableCell>
                      <UITableCell align="right">
                        {formatDamage(stats.damageByTowerType[towerType] ?? 0)}
                      </UITableCell>
                      <UITableCell align="right" plain>
                        <UIMoney
                          money={stats.spendByTowerType[towerType] ?? 0}
                          variant="small"
                          iconSize={12}
                          className="inline-flex"
                        />
                      </UITableCell>
                      <UITableCell align="right" plain>
                        <span className="inline-flex flex-col items-end">
                          <UITypography variant="medium" as="span">
                            {getTowerKills(stats, towerType)}
                          </UITypography>
                          {breakdown && (
                            <UITypography
                              variant="small"
                              as="span"
                              className="text-muted-foreground"
                            >
                              {breakdown}
                            </UITypography>
                          )}
                        </span>
                      </UITableCell>
                    </UITableRow>
                  );
                })}
              </UITable>
            </div>
          </section>
        )}

        {/* Kills by enemy across every tower — the additional breakdown. */}
        {activeEnemyTypes.length > 0 && (
          <section className="flex flex-col gap-2">
            <UITypography variant="small" className="tracking-wider text-muted-foreground">
              {t("runDetails.byEnemy")}
            </UITypography>
            <div className="h-px w-full bg-white/20" />
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              {activeEnemyTypes.map((enemyType) => (
                <div
                  key={enemyType}
                  className="flex items-center justify-between gap-2"
                >
                  <UITypography variant="small" className="truncate">
                    {t(`enemies.${enemyType}.name`)}
                  </UITypography>
                  <UITypography variant="small" className="text-muted-foreground">
                    ×{killsByEnemy[enemyType]}
                  </UITypography>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Selected enemy upgrades, same rows as the in-game stats modal. */}
        {upgradeEntries.length > 0 && (
          <section className="flex flex-col gap-2">
            <UITypography variant="small" className="tracking-wider text-muted-foreground">
              {t("runDetails.upgrades")}
            </UITypography>
            <div className="h-px w-full bg-white/20" />
            <div className="flex flex-col gap-2">
              {upgradeEntries.map(({ upgrade, stackTier }) => (
                <EnemyUpgradeRow
                  key={upgrade.id}
                  upgrade={upgrade}
                  stackTier={stackTier}
                />
              ))}
            </div>
          </section>
        )}

        {/* Aggregate damage/spend totals. */}
        {(totalDamage > 0 || totalSpend > 0) && (
          <section className="flex flex-col gap-2 rounded-md border border-border/60 bg-muted/30 p-3">
            <UITypography variant="small" className="tracking-wider text-muted-foreground">
              {t("runDetails.totals")}
            </UITypography>
            <div className="flex flex-row justify-between">
              <UITypography variant="small">
                {t("gameOver.statDamage")}
              </UITypography>
              <UITypography variant="small">
                {formatDamage(totalDamage)}
              </UITypography>
            </div>
            <div className="flex flex-row justify-between">
              <UITypography variant="small">
                {t("gameOver.statSpent")}
              </UITypography>
              <UIMoney
                money={totalSpend}
                variant="small"
                iconSize={12}
                className="inline-flex"
              />
            </div>
          </section>
        )}
      </UICardContent>
    </UICard>
  );
};
