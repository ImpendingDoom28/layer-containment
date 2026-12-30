import { useRuntimeEnemies } from "@/app/hooks/useRuntimeConfig";
import { FC, useEffect, useState, type AnimationEvent } from "react";
import { useTranslation } from "react-i18next";

import type { EnemyType, GameStatus, TowerType } from "../../game/types/game";
import type { RunStatsSnapshot } from "../../game/ecs/selectors/runStats";
import {
  towerTypesSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { IsLevel, LevelWaves } from "../../game/ecs/traits/level";
import { useQuests } from "../../app/hooks/useQuests";
import { useQueryFirst, useTrait } from "koota/react";

import { IsRun } from "../../game/ecs/traits/gameRun";
import { WaveCounter } from "../../game/ecs/traits/runProgress";
import { UIButton } from "../kit/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardFooter,
  UICardHeader,
  UICardTitle,
} from "../kit/UICard";
import { UIMoney } from "../kit/UIMoney";
import { UITable, UITableCell, UITableRow } from "../kit/UITable";
import { UITypography } from "../kit/UITypography";
import { cn } from "../kit/lib/twUtils";
import { HUDOverlay } from "./HUDOverlay";
import { QuestList } from "./HUDQuests";

// Trim large damage totals so the stats table stays readable.
const formatDamage = (damage: number): string => {
  if (damage < 1000) return String(Math.round(damage));
  if (damage < 10000) return `${(damage / 1000).toFixed(1)}k`;
  return `${Math.round(damage / 1000)}k`;
};

type HUDGameOverProps = {
  gameStatus: GameStatus;
  money: number;
  stats: RunStatsSnapshot;
  onRestart: () => void;
  onGoToMainMenu: () => void;
  /** Starts the next level; offered on a win only when supplied. */
  onNextLevel?: () => void | Promise<void>;
};

export const HUDGameOver: FC<HUDGameOverProps> = ({
  gameStatus,
  money,
  stats,
  onRestart,
  onGoToMainMenu,
  onNextLevel,
}) => {
  const { t } = useTranslation();

  // The run's wave counter lives on the `IsRun` entity.
  const runEntity = useQueryFirst(IsRun);
  const waveCounter = useTrait(runEntity, WaveCounter);
  const currentWave = waveCounter?.currentWave ?? 0;

  // Types come from the game config.
  const towerTypes = useGameStore(towerTypesSelector);
  const enemyTypes = useRuntimeEnemies();
  // The level's statics live on the world's `IsLevel` entity.
  const levelEntity = useQueryFirst(IsLevel);
  const levelWaves = useTrait(levelEntity, LevelWaves);
  const totalWaves = levelWaves?.totalWaves ?? 0;
  const { quests: questConfigs, counters: questCounters } = useQuests();

  // Keep the overlay mounted through its exit animation.
  const [hasOpened, setHasOpened] = useState(false);
  const [closing, setClosing] = useState(false);
  // Remember the final stats/outcome so they stay stable during the exit.
  const [frozen, setFrozen] = useState({
    currentWave,
    totalWaves,
    money,
    stats,
    quests: questConfigs,
    counters: questCounters,
    isWin: false,
  });

  const isEnd = gameStatus === "gameOver" || gameStatus === "won";

  useEffect(() => {
    if (isEnd) {
      setFrozen({
        currentWave,
        totalWaves,
        money,
        stats,
        quests: questConfigs,
        counters: questCounters,
        isWin: gameStatus === "won",
      });
      setHasOpened(true);
      setClosing(false);
    } else if (hasOpened) {
      setClosing(true);
    }
  }, [
    isEnd,
    hasOpened,
    gameStatus,
    currentWave,
    totalWaves,
    money,
    stats,
    questConfigs,
    questCounters,
  ]);

  const handleCardAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    // Child animations bubble up, so check the target.
    if (
      event.target === event.currentTarget &&
      event.animationName === "exit"
    ) {
      setHasOpened(false);
      setClosing(false);
    }
  };

  if (!hasOpened) return null;

  const { isWin, quests, counters } = frozen;
  const runStats = frozen.stats;

  // Types come from the config.
  const allTowerTypes = Object.keys(towerTypes ?? {}) as TowerType[];
  const allEnemyTypes = Object.keys(enemyTypes ?? {}) as EnemyType[];

  const totalKillsByTower = (towerType: TowerType): number =>
    Object.values(runStats.killsByTowerType[towerType] ?? {}).reduce(
      (sum, count) => sum + count,
      0
    );

  // Only tower types that did something appear in the table.
  const activeTowerTypes = allTowerTypes.filter((towerType) => {
    const damage = runStats.damageByTowerType[towerType] ?? 0;
    const spend = runStats.spendByTowerType[towerType] ?? 0;
    return damage > 0 || spend > 0 || totalKillsByTower(towerType) > 0;
  });

  return (
    <HUDOverlay
      className={cn(closing && "pointer-events-none")}
      // Wider content box than the overlay default.
      contentClassName={cn(
        "max-w-xl md:max-w-2xl",
        closing && "pointer-events-none"
      )}
    >
      <UICard
        className={cn(
          closing
            ? "animate-out fade-out slide-out-to-bottom-10 duration-200 ease-in"
            : "animate-in fade-in slide-in-from-bottom-10 zoom-in-95 duration-300 ease-out"
        )}
        onAnimationEnd={handleCardAnimationEnd}
      >
        <UICardHeader className="space-y-4">
          <UICardTitle className="justify-center">
            <UITypography
              variant="h1"
              className={isWin ? "text-green-400" : "text-red-400"}
            >
              {isWin ? t("gameOver.victory") : t("gameOver.gameOver")}
            </UITypography>
          </UICardTitle>
          {isWin && (
            <div className="p-4 text-center rounded bg-green-900/50">
              <UITypography variant="small" className="text-green-300">
                {t("gameOver.victoryMessage")}
              </UITypography>
            </div>
          )}

          {!isWin && (
            <div className="p-4 text-center rounded bg-red-900/50">
              <UITypography variant="small" className="text-red-300">
                {t("gameOver.defeatMessage")}
              </UITypography>
            </div>
          )}
        </UICardHeader>

        <UICardContent className="gap-4">
          <div className="flex flex-row flex-wrap items-center justify-center gap-4">
            <div className="text-center">
              <UITypography variant="small" className="text-muted-foreground">
                {t("gameOver.finalMoney")}
              </UITypography>
              <div className="flex items-center justify-center">
                <UIMoney money={frozen.money} variant="h3" iconSize={20} />
              </div>
            </div>

            <div className="text-center">
              <UITypography variant="small" className="text-muted-foreground">
                {t("gameOver.totalEarned")}
              </UITypography>
              <div className="flex items-center justify-center">
                <UIMoney
                  money={runStats.totalEarned}
                  variant="h3"
                  iconSize={20}
                />
              </div>
            </div>

            <div className="text-center">
              <UITypography variant="small" className="text-muted-foreground">
                {t("gameOver.enemiesKilled")}
              </UITypography>
              <UITypography variant="h3">{frozen.stats.totalKills}</UITypography>
            </div>
            <div className="text-center">
              <UITypography variant="small" className="text-muted-foreground">
                {t("gameOver.wavesSurvived")}
              </UITypography>
              <UITypography variant="h3">
                {frozen.currentWave} / {frozen.totalWaves}
              </UITypography>
            </div>
          </div>

          {/* Quests from the frozen snapshot, stable during the exit. */}
          <QuestList quests={quests} counters={counters} />

          {activeTowerTypes.length > 0 && (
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
                  const killsByEnemy =
                    runStats.killsByTowerType[towerType] ?? {};
                  const breakdown = allEnemyTypes
                    .filter((enemyType) => (killsByEnemy[enemyType] ?? 0) > 0)
                    .map(
                      (enemyType) =>
                        `${t(`enemies.${enemyType}.name`)} ×${killsByEnemy[enemyType]}`
                    )
                    .join(" · ");

                  return (
                    <UITableRow
                      key={towerType}
                      className="border-t border-white/10"
                    >
                      <UITableCell>{t(`towers.${towerType}.name`)}</UITableCell>
                      <UITableCell align="right">
                        {formatDamage(
                          runStats.damageByTowerType[towerType] ?? 0
                        )}
                      </UITableCell>
                      <UITableCell align="right" plain>
                        <UIMoney
                          money={runStats.spendByTowerType[towerType] ?? 0}
                          variant="small"
                          iconSize={12}
                          className="inline-flex"
                        />
                      </UITableCell>
                      <UITableCell align="right" plain>
                        <span className="inline-flex flex-col items-end">
                          <UITypography variant="medium" as="span">
                            {totalKillsByTower(towerType)}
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
          )}
        </UICardContent>

        <UICardFooter className="flex flex-row flex-wrap justify-end gap-3">
          <UIButton onClick={onGoToMainMenu} variant={"ghost"}>
            {t("gameOver.goToMainMenu")}
          </UIButton>
          {/* "Next Level" takes the primary slot on a win. */}
          <UIButton
            onClick={onRestart}
            variant={isWin && onNextLevel ? "outline" : "default"}
          >
            {t("gameOver.playAgain")}
          </UIButton>
          {isWin && onNextLevel && (
            <UIButton onClick={() => void onNextLevel()}>
              {t("gameOver.nextLevel")}
            </UIButton>
          )}
        </UICardFooter>
      </UICard>
    </HUDOverlay>
  );
};
