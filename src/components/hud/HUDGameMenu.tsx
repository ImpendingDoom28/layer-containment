import { FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryFirst, useTrait, useWorld } from "koota/react";

import { Icon } from "../ui/Icon";
import type { GameStatus } from "../../core/types/game";
import {
  setShowRunDetailsSelector,
  setShowSettingsSelector,
  setShowSettingsOverviewSelector,
  showRunDetailsSelector,
  showSettingsSelector,
  showSettingsOverviewSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { IsLevel, LevelWaves } from "../../core/ecs/traits/level";
import { IsRun } from "../../core/ecs/traits/gameRun";
import { Money } from "../../core/ecs/traits/money";
import { WaveCounter } from "../../core/ecs/traits/runProgress";
import { getRunStats } from "../../core/ecs/selectors/runStats";
import { useQuests } from "../../core/hooks/useQuests";
import type { HeldClose } from "../../core/hooks/useHeldClose";
import { UIButton } from "../ui/buttons/UIButton";
import { UICard, UICardContent, UICardHeader, UICardTitle } from "../ui/UICard";
import { UIConfirmModal } from "../ui/UIConfirmModal";
import { UITypography } from "../ui/UITypography";
import { cn } from "../ui/lib/twUtils";
import { HUDRunDetails } from "./HUDRunDetails";
import { HUDSettingsOverview } from "./HUDSettingsOverview";
import { HUDSettings } from "./HUDSettings";
import { HUDSidePanel } from "./HUDSidePanel";
import { BlurBackdrop } from "./main/BlurBackdrop";
import { useBlurBackdrop } from "../../core/hooks/utils/useBlurBackdrop";

type HUDGameMenuProps = {
  gameStatus: GameStatus;
  close: HeldClose;
  onResume: () => void | Promise<void>;
  onRestart: () => void | Promise<void>;
  onGoToMainMenu: () => void | Promise<void>;
  className?: string;
};

export const HUDGameMenu: FC<HUDGameMenuProps> = ({
  gameStatus,
  close,
  onResume,
  onRestart,
  onGoToMainMenu,
  className,
}) => {
  const { t } = useTranslation();
  const { closing, startClose, startCloseImmediate, finishClose, cancelClose } =
    close;
  const { menuRef, blurDimensions, setBlurDimensions } = useBlurBackdrop();
  const setShowSettings = useGameStore(setShowSettingsSelector);
  const showSettings = useGameStore(showSettingsSelector);
  const setShowRunDetails = useGameStore(setShowRunDetailsSelector);
  const showRunDetails = useGameStore(showRunDetailsSelector);
  const setShowSettingsOverview = useGameStore(setShowSettingsOverviewSelector);
  const showSettingsOverview = useGameStore(showSettingsOverviewSelector);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);

  // Live run reads for the details view (the menu opens mid-run, so the run
  // entity is still alive and the snapshot reflects the current run).
  const world = useWorld();
  const { quests, counters } = useQuests();
  const levelEntity = useQueryFirst(IsLevel);
  const levelWaves = useTrait(levelEntity, LevelWaves);
  const totalWaves = levelWaves?.totalWaves ?? 0;
  const runEntity = useQueryFirst(IsRun);
  const waveCounter = useTrait(runEntity, WaveCounter);
  const currentWave = waveCounter?.currentWave ?? 0;
  const money = useTrait(runEntity, Money)?.balance ?? 0;
  const runStats = getRunStats(world);

  useEffect(() => {
    if (gameStatus !== "gameMenu") {
      cancelClose();
      setShowSettings(false);
      setShowRunDetails(false);
      setShowSettingsOverview(false);
      setShowExitConfirm(false);
      setShowRestartConfirm(false);
    }
  }, [gameStatus, setShowRunDetails, setShowSettingsOverview]);

  const handleBackdropFaded = () => {
    setShowSettings(false);
    setShowRunDetails(false);
    setShowSettingsOverview(false);
    finishClose(onResume);
  };

  if (gameStatus !== "gameMenu") return null;

  return (
    <>
      <BlurBackdrop
        isMenu={false}
        blurDimensions={blurDimensions}
        setBlurDimensions={setBlurDimensions}
        menuRef={menuRef}
        hasInteracted
        fading={closing}
        onFaded={handleBackdropFaded}
      />
      <HUDSidePanel side="left" menuRef={menuRef} closing={closing}>
        {showRunDetails ? (
          <HUDRunDetails
            stats={runStats}
            money={money}
            currentWave={currentWave}
            totalWaves={totalWaves}
            quests={quests}
            counters={counters}
            onBack={() => setShowRunDetails(false)}
          />
        ) : showSettingsOverview ? (
          <HUDSettingsOverview
            className="w-full"
            onBack={() => setShowSettingsOverview(false)}
          />
        ) : showSettings ? (
          <HUDSettings className="w-full" />
        ) : (
          <UICard
            className={cn("flex h-full w-full bg-transparent", className)}
          >
            <UICardHeader>
              <UICardTitle>
                <UIButton
                  onClick={() => startClose(onResume)}
                  variant="ghost"
                  size="icon"
                  aria-label={t("gameMenu.resume")}
                >
                  <Icon name="ArrowLeft" />
                </UIButton>
                <UITypography variant="h4">{t("gameMenu.title")}</UITypography>
              </UICardTitle>
            </UICardHeader>
            <UICardContent className="flex flex-col flex-1 min-h-0 gap-1 overflow-y-auto">
              <div className="flex flex-col h-full">
                <div className="mt-auto flex flex-col">
                  <UIButton
                    onClick={() => startClose(onResume)}
                    className="justify-between text-sm text-left group text-foreground"
                  >
                    <span className="transition-transform group-hover:translate-x-1">
                      {t("gameMenu.continue")}
                    </span>
                    <Icon
                      name="ArrowRight"
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </UIButton>
                  <UIButton
                    onClick={() => setShowRestartConfirm(true)}
                    variant="ghost"
                    className="justify-between text-sm text-left group text-foreground hover:border-primary/30"
                  >
                    <span className="transition-transform group-hover:translate-x-1">
                      {t("gameMenu.restart")}
                    </span>
                    <Icon
                      name="ArrowRight"
                      color="muted"
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </UIButton>
                  <UIButton
                    onClick={() => setShowSettings(true)}
                    variant="ghost"
                    className="justify-between text-sm text-left group text-foreground hover:border-primary/30 mt-8"
                  >
                    <span className="transition-transform group-hover:translate-x-1">
                      {t("gameMenu.settings")}
                    </span>
                    <Icon
                      name="ArrowRight"
                      color="muted"
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </UIButton>
                  <UIButton
                    onClick={() => setShowRunDetails(true)}
                    variant="ghost"
                    className="justify-between text-sm text-left group text-foreground hover:border-primary/30"
                  >
                    <span className="transition-transform group-hover:translate-x-1">
                      {t("gameMenu.details")}
                    </span>
                    <Icon
                      name="ArrowRight"
                      color="muted"
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </UIButton>
                  <UIButton
                    onClick={() => setShowSettingsOverview(true)}
                    variant="ghost"
                    className="justify-between text-sm text-left group text-foreground hover:border-primary/30"
                  >
                    <span className="transition-transform group-hover:translate-x-1">
                      {t("gameMenu.settingsOverview")}
                    </span>
                    <Icon
                      name="ArrowRight"
                      color="muted"
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </UIButton>
                  <UIButton
                    onClick={() => setShowExitConfirm(true)}
                    variant="ghost"
                    className="justify-between text-sm text-left group text-foreground hover:border-primary/30"
                  >
                    <span className="transition-transform group-hover:translate-x-1">
                      {t("gameMenu.goToMainMenu")}
                    </span>
                    <Icon
                      name="ArrowRight"
                      color="muted"
                      size={16}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </UIButton>
                </div>
              </div>
            </UICardContent>
          </UICard>
        )}
      </HUDSidePanel>
      <UIConfirmModal
        open={showExitConfirm}
        title={t("gameMenu.exitGame")}
        message={t("gameMenu.exitGameMessage")}
        confirmLabel={t("gameMenu.proceed")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => {
          setShowExitConfirm(false);
          startCloseImmediate(onGoToMainMenu);
        }}
        onOpenChange={setShowExitConfirm}
      />
      <UIConfirmModal
        open={showRestartConfirm}
        title={t("gameMenu.restartGame")}
        message={t("gameMenu.restartGameMessage")}
        confirmLabel={t("gameMenu.proceed")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => {
          setShowRestartConfirm(false);
          startCloseImmediate(onRestart);
        }}
        onOpenChange={setShowRestartConfirm}
      />
    </>
  );
};
