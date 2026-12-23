import { FC, useEffect, useState, type AnimationEvent } from "react";
import { useTranslation } from "react-i18next";

import type { GameStatus } from "../../core/types/game";
import type { QuestConfig, QuestCounters } from "../../core/types/quests";
import type { RunStatsSnapshot } from "../../core/ecs/selectors/runStats";
import { IsLevel, LevelWaves } from "../../core/ecs/traits/level";
import { useQuests } from "../../core/hooks/useQuests";
import { useQueryFirst, useTrait } from "koota/react";

import { IsRun } from "../../core/ecs/traits/gameRun";
import { WaveCounter } from "../../core/ecs/traits/runProgress";
import { UIButton } from "../ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardFooter,
  UICardHeader,
  UICardTitle,
} from "../ui/UICard";
import { UIMoney } from "../ui/UIMoney";
import { UITypography } from "../ui/UITypography";
import { cn } from "../ui/lib/twUtils";
import { HUDOverlay } from "./HUDOverlay";
import { QuestList } from "./HUDQuests";
import { HUDRunDetails } from "./HUDRunDetails";

type HUDGameOverProps = {
  gameStatus: GameStatus;
  money: number;
  stats: RunStatsSnapshot;
  onRestart: () => void;
  onGoToMainMenu: () => void;
  /** Starts the next level; offered on a win only when supplied. */
  onNextLevel?: () => void | Promise<void>;
};

type FrozenRun = {
  currentWave: number;
  totalWaves: number;
  money: number;
  stats: RunStatsSnapshot;
  isWin: boolean;
  quests: QuestConfig[];
  counters: QuestCounters;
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

  // The level's statics live on the world's `IsLevel` entity.
  const levelEntity = useQueryFirst(IsLevel);
  const levelWaves = useTrait(levelEntity, LevelWaves);
  const totalWaves = levelWaves?.totalWaves ?? 0;
  const { quests: questConfigs, counters: questCounters } = useQuests();

  // Keep the overlay mounted through its exit animation.
  const [hasOpened, setHasOpened] = useState(false);
  const [closing, setClosing] = useState(false);
  // Remember the final stats/outcome so they stay stable during the exit.
  const [frozen, setFrozen] = useState<FrozenRun>({
    currentWave,
    totalWaves,
    money,
    stats,
    isWin: false,
    quests: questConfigs,
    counters: questCounters,
  });
  // Content swap inside the card: the summary or the details view.
  const [showDetails, setShowDetails] = useState(false);

  const isEnd = gameStatus === "gameOver" || gameStatus === "won";

  useEffect(() => {
    if (isEnd) {
      setFrozen({
        currentWave,
        totalWaves,
        money,
        stats,
        isWin: gameStatus === "won",
        quests: questConfigs,
        counters: questCounters,
      });
      // Reset the details toggle only when a new end-of-run view opens, not on
      // every snapshot refresh — a fresh `stats` object from an unrelated
      // parent update (e.g. a page-visibility change) must not collapse an
      // open details view mid-exit.
      if (!hasOpened) {
        setShowDetails(false);
      }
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

  const { isWin } = frozen;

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
        <UICardHeader className="space-y-2">
          <UICardTitle className="justify-center">
            <UITypography
              variant="h4"
              className={isWin ? "text-green-400" : "text-red-400"}
            >
              {isWin ? t("gameOver.victory") : t("gameOver.gameOver")}
            </UITypography>
          </UICardTitle>
          <UICardDescription className="text-center">
            {isWin
              ? t("gameOver.victoryMessage")
              : t("gameOver.defeatMessage")}
          </UICardDescription>
        </UICardHeader>

        <UICardContent className="gap-4">
          {showDetails ? (
            <HUDRunDetails
              stats={frozen.stats}
              money={frozen.money}
              currentWave={frozen.currentWave}
              totalWaves={frozen.totalWaves}
              quests={frozen.quests}
              counters={frozen.counters}
              onBack={() => setShowDetails(false)}
            />
          ) : (
            <>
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
                      money={frozen.stats.totalEarned}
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
              <QuestList quests={frozen.quests} counters={frozen.counters} />

              {/* The expanded breakdown lives in the details view; the summary
                  stays compact so the win screen reads at a glance. */}
              <div className="flex justify-center">
                <UIButton
                  variant="outline"
                  onClick={() => setShowDetails(true)}
                >
                  {t("gameOver.showDetails")}
                </UIButton>
              </div>
            </>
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
