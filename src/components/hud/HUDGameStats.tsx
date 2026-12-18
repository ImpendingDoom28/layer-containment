import { FC } from "react";
import { useTranslation } from "react-i18next";

import { Icon, type IconColor } from "../ui/Icon";
import { UIButton } from "@/components/ui/buttons/UIButton";
import { useIsMobile } from "../../core/hooks/useIsMobile";

import type { GameStatus } from "../../core/types/game";
import { UITypography } from "../ui/UITypography";
import { UICard, UICardContent } from "../ui/UICard";
import { IsLevel, LevelWaves } from "../../core/ecs/traits/level";
import { useQueryFirst, useTrait } from "koota/react";

import { IsRun } from "../../core/ecs/traits/gameRun";
import { WaveCounter } from "../../core/ecs/traits/runProgress";
import {
  IsWaveState,
  WaveReadiness,
} from "../../core/ecs/traits/wave";
import { HUDWrapper } from "./HUDWrapper";
import { HUDEnemyUpgrades } from "./HUDEnemyUpgrades";
import { HUDMoneyCard } from "./HUDMoneyCard";
import { HUDQuests } from "./HUDQuests";

type HUDGameStatsProps = {
  health: number;
  remainingEnemies: number;
  gameStatus: GameStatus;
  onStartWave: () => void;
  onOpenGameMenu: () => void;
};

export const HUDGameStats: FC<HUDGameStatsProps> = ({
  health,
  remainingEnemies,
  gameStatus,
  onStartWave,
  onOpenGameMenu,
}) => {
  const { t } = useTranslation();
  // The level's statics live on the world's `IsLevel` entity now (the
  // simulation and the view read the same source): the wave plan comes off
  // the level entity.
  const levelEntity = useQueryFirst(IsLevel);
  const levelWaves = useTrait(levelEntity, LevelWaves);
  const totalWaves = levelWaves?.totalWaves ?? 0;
  // The run's wave counter lives on the `IsRun` entity now (the wave system
  // and the wave actions read/write it from the world).
  const runEntity = useQueryFirst(IsRun);
  const waveCounter = useTrait(runEntity, WaveCounter);
  const currentWave = waveCounter?.currentWave ?? 0;
  // The wave system's derived view state lives on the world now (the wave
  // system publishes it on the wave-state entity); reading it through
  // `useTrait` re-renders only when a flag actually changes.
  const waveStateEntity = useQueryFirst(IsWaveState);
  const waveReadiness = useTrait(waveStateEntity, WaveReadiness);
  const nextWaveReady = waveReadiness?.nextWaveReady ?? true;
  const revealSettled = waveReadiness?.revealSettled ?? true;

  const isMobile = useIsMobile();

  const getHealthColor = (): IconColor => {
    if (health > 15) return "green";
    if (health > 8) return "yellow";
    return "red";
  };

  const getHealthTextClass = (): string => {
    if (health > 15) return "text-green-400";
    if (health > 8) return "text-yellow-400";
    return "text-red-400";
  };

  const waveLabel = `${currentWave} / ${totalWaves}`;
  const showEnemies =
    currentWave > 0 && currentWave <= totalWaves && remainingEnemies > 0;
  // While the level's comet is still in flight the wave-1 button is withheld
  // (the portals have not settled on the ground yet); it reappears once the
  // reveal has settled and `nextWaveReady` is set.
  const showStartWave =
    currentWave < totalWaves && nextWaveReady && (currentWave > 0 || revealSettled);
  const paused = gameStatus === "paused";

  if (isMobile) {
    return (
      <HUDWrapper
        data-testid="game-stats-header"
        className="inset-x-0 top-0 bottom-auto flex flex-col border-b border-white/10 bg-card backdrop-blur-sm"
      >
        <div
          data-testid="game-stats"
          className="ui-menu-tilt ui-menu-tilt-left flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1.5"
        >
          <HUDMoneyCard variant="medium" iconSize={14} />
          <div className="flex items-center gap-1.5">
            <Icon name="HeartPulse" color={getHealthColor()} size={14} />
            <UITypography variant="medium" className={getHealthTextClass()}>
              {health}
            </UITypography>
          </div>
          <div className="flex items-center gap-1">
            <UITypography variant="small" className="text-gray-300">
              {t("gameStats.wave")}:
            </UITypography>
            <UITypography
              variant="medium"
              whiteSpace="nowrap"
              data-testid="wave-count"
            >
              {waveLabel}
            </UITypography>
          </div>
          {showEnemies && (
            <UITypography variant="medium" whiteSpace="nowrap">
              {remainingEnemies}
            </UITypography>
          )}
          <UIButton
            data-testid="mobile-menu-button"
            onClick={onOpenGameMenu}
            variant="secondary"
            size="icon"
            aria-label={t("gameMenu.title")}
            className="shrink-0"
          >
            <Icon name="Menu" />
          </UIButton>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 pb-2">
          {showStartWave && (
            <UIButton
              data-testid="wave-start"
              onClick={onStartWave}
              variant="default"
              size="sm"
              className="shrink-0"
            >
              <Icon name="Play" size={14} /> {t("gameStats.startNextWave")}
            </UIButton>
          )}
          {paused && (
            <UIButton
              variant="default"
              size="icon-sm"
              className="px-1 shrink-0"
              data-testid="paused-indicator"
            >
              <Icon name="Pause" size={16} />
            </UIButton>
          )}
          <HUDEnemyUpgrades />
        </div>
      </HUDWrapper>
    );
  }

  return (
    <HUDWrapper className="bottom-auto left-auto w-80 top-4 right-4">
      <div className="flex flex-col w-full h-full ui-menu-tilt ui-menu-tilt-right gap-3">
        <UICard className="flex-1">
          <UICardContent className="gap-4">
            <div className="flex flex-row items-center justify-between gap-4">
              <div className="flex items-center">
                <HUDMoneyCard variant="h4" iconSize={20} />
              </div>
              <div className="flex items-center gap-2">
                <Icon name="HeartPulse" color={getHealthColor()} size={20} />
                <UITypography variant="h4" className={getHealthTextClass()}>
                  {health}
                </UITypography>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex flex-row items-center gap-1">
                <UITypography variant="body">
                  {t("gameStats.wave")}:
                </UITypography>
                <UITypography
                  variant="medium"
                  whiteSpace="nowrap"
                  data-testid="wave-count"
                >
                  {`${currentWave} / ${totalWaves}`}
                </UITypography>
              </div>

              {currentWave > 0 &&
                currentWave <= totalWaves &&
                remainingEnemies > 0 && (
                  <div className="flex flex-row items-center gap-1">
                    <UITypography variant="body">
                      {t("gameStats.enemies")}:
                    </UITypography>
                    <UITypography variant="medium" whiteSpace="nowrap">
                      {remainingEnemies}
                    </UITypography>
                  </div>
                )}
            </div>

            <div className="flex flex-col gap-2">
              <HUDEnemyUpgrades />
              {showStartWave && (
                <UIButton
                  data-testid="wave-start"
                  onClick={onStartWave}
                  variant="default"
                >
                  <Icon name="Play" /> {t("gameStats.startNextWave")}
                </UIButton>
              )}
              {gameStatus === "paused" && (
                <UIButton
                  variant="default"
                  size={"icon-sm"}
                  className="px-1 w-fit"
                  data-testid="paused-indicator"
                >
                  <Icon name="Pause" size={16} />
                </UIButton>
              )}
            </div>
          </UICardContent>
        </UICard>
        {/* The level's objectives, directly under the stats card: main quests
            first, bonus quests below (transparent background). */}
        <HUDQuests />
      </div>
    </HUDWrapper>
  );
};
