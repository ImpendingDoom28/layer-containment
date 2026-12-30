import { FC, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWorld } from "koota/react";
import { Stats } from "@react-three/drei";

import { GameScene } from "../../render/scenes/game/GameScene";
import { MainMenuScene } from "../../render/scenes/mainMenu/MainMenuScene";
import { FocusDimPrewarm } from "../../render/entities/effects/FocusDim";
import { RangeFadeWallPrewarm } from "../../render/entities/effects/RangeFadeWall";
import { HUDTowerShop } from "../../ui/hud/HUDTowerShop";
import { HudAnimationSystem } from "../../ui/hud/HudAnimationSystem";
import { HUDGameStats } from "../../ui/hud/HUDGameStats";
import { HUDBossBar } from "../../ui/hud/HUDBossBar";
import { HUDBossWaveBanner } from "../../ui/hud/HUDBossWaveBanner";
import { HUDGameOver } from "../../ui/hud/HUDGameOver";
import { HUDMainMenu } from "../../ui/hud/main/HUDMainMenu";
import { HUDMainMenuIntro } from "../../ui/hud/main/HUDMainMenuIntro";
import { HUDGameMenu } from "../../ui/hud/HUDGameMenu";
import { HUDControlsIntroModal } from "../../ui/hud/HUDControlsIntroModal";
import { HUDUpdateNotice } from "../../ui/hud/HUDUpdateNotice";
import { HUDUpgradePanel } from "../../ui/hud/HUDUpgradePanel";
import { HUDPauseOverlay } from "../../ui/hud/HUDPauseOverlay";
import { HUDBaseDamageFlash } from "../../ui/hud/HUDBaseDamageFlash";
import { HUDMobileControls } from "../../ui/hud/HUDMobileControls";
import { HUDLoading } from "../../ui/hud/HUDLoading";
import { HUDLevelLoadError } from "../../ui/hud/HUDLevelLoadError";
import { KeyboardHandlingSystem } from "../../render/systems/KeyboardHandlingSystem";
import { PostFX } from "../../render/scenes/shared/PostFX";
import { ShaderReadyGate } from "../../render/systems/ShaderReadyGate";
import { BackgroundGameLoopSystem } from "../../render/systems/BackgroundGameLoopSystem";
import { setSimClock } from "../../render/contexts/simTimeBridge";
import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../../game/configs/playableLevels";
import { useGameSystem } from "../hooks/useGameSystem";
import { useBaseHealth } from "../hooks/useBaseHealth";
import { useLevelSystem } from "../hooks/useLevelSystem";
import { useUpgradesSystem } from "../hooks/useUpgradesSystem";
import { useHeldClose } from "../hooks/useHeldClose";
import { useLoadingTransition } from "../hooks/useLoadingTransition";
import { useMenuParallax } from "../hooks/useMenuParallax";
import {
  hasSeenControlsIntro,
  markControlsIntroSeen,
} from "../persistence/hasSeenControlsIntro";
import { PageWrapper } from "./PageWrapper";
import { useSceneModels } from "../../render/hooks/useSceneModels";
import { warmSceneModels } from "../../render/assets/modelLoading";
import { useMainMenuIntroStore } from "../stores/useMainMenuIntroStore";

import {
  updateStatusSelector,
  useUpdateStore,
} from "../pwa/useUpdateStore";
import { getRunStats } from "../../game/ecs/selectors/runStats";
import { SimulationClockProvider } from "../../render/contexts/SimulationClockContext";
import {
  showAlmanacSelector,
  showLevelPickerSelector,
  showProfilesSelector,
  showSettingsSelector,
  useGameStore,
} from "../stores/useGameStore";
import { WaterClockProvider } from "../../render/contexts/WaterClockContext";
import { createAppSession } from "../appSession";
import { GameSessionSystem } from "../../render/systems/GameSessionSystem";
import { AppCanvas } from "../../render/scenes/shared/AppCanvas";

type GamePageProps = {
  onOpenLevelEditor: () => void;
  onOpenTestingLevel: () => void;
  onOpenStressLevel: () => void;
};

export const GamePage: FC<GamePageProps> = ({
  onOpenLevelEditor,
  onOpenTestingLevel,
  onOpenStressLevel,
}) => {
  const { t } = useTranslation();
  const [activePlayableLevel, setActivePlayableLevel] =
    useState<PlayableLevelId>(PLAYABLE_LEVEL_IDS[0]);
  const [loadingLevel, setLoadingLevel] = useState<PlayableLevelId>(
    PLAYABLE_LEVEL_IDS[0]
  );
  const [areShadersReady, setAreShadersReady] = useState(false);
  useMenuParallax();
  const {
    shouldDisableControls,
    gameStatus,
    openGameMenu,
    closeGameMenu,
    shouldLockCamera,
    debug,
    isGameConfigLoaded,
  } = useGameSystem();
  const {
    money,
    placeTower,
    sellTower,
    isLevelConfigLoaded,
    levelLoadError,
    retryLevelLoad,
  } = useLevelSystem();
  const { onEnemyUpgradePick } = useUpgradesSystem();

  // The auto-reload below must not fire while a menu sub-view is open.
  const showSettings = useGameStore(showSettingsSelector);
  const showAlmanac = useGameStore(showAlmanacSelector);
  const showLevelPicker = useGameStore(showLevelPickerSelector);
  const showProfiles = useGameStore(showProfilesSelector);

  const baseHealth = useBaseHealth();
  const world = useWorld();
  const session = useMemo(() => createAppSession({ world }), [world]);

  // Reload into the cached update only from the plain main menu — never
  // mid-run, with a sub-view open, or while a run is starting.
  const updateStatus = useUpdateStore(updateStatusSelector);
  useEffect(() => {
    const inPlainMenu =
      gameStatus === "menu" &&
      !showSettings &&
      !showAlmanac &&
      !showLevelPicker &&
      !showProfiles &&
      !session.isRunStarting;
    if (updateStatus === "ready" && inPlainMenu) {
      window.location.reload();
    }
  }, [
    updateStatus,
    gameStatus,
    showSettings,
    showAlmanac,
    showLevelPicker,
    showProfiles,
    session,
  ]);

  // Invalidate a start in flight at unmount so it can't mutate shared state
  // from another route.
  useEffect(() => session.dispose, [session]);

  // Expose the sim clock to DOM consumers outside the Canvas.
  useEffect(() => {
    setSimClock(session.clock);
    return () => setSimClock(null);
  }, [session]);

  const gameMenuClose = useHeldClose();

  const { getRemainingEnemiesInWave, startWave } = session;

  const onStartGameWithLevel = useCallback(
    async (level: PlayableLevelId) => {
      // Commit only once the run started; a failed load must not desync the picker.
      try {
        setLoadingLevel(level);
        if (await session.startRun(level)) {
          setActivePlayableLevel(level);
        }
      } catch (error) {
        console.error(`Failed to start level "${level}".`, error);
      }
    },
    [session]
  );

  const onRestart = useCallback(() => {
    session.restartRun().catch((error) => {
      console.error("Failed to restart the run.", error);
    });
  }, [session]);

  const onGoToMainMenu = useCallback(() => {
    session.endRun();
  }, [session]);

  const nextLevelId =
    PLAYABLE_LEVEL_IDS[PLAYABLE_LEVEL_IDS.indexOf(activePlayableLevel) + 1] ??
    null;

  const onStartNextLevel = useCallback(() => {
    if (nextLevelId) void onStartGameWithLevel(nextLevelId);
  }, [nextLevelId, onStartGameWithLevel]);

  const remainingEnemies = getRemainingEnemiesInWave();
  const isMenu = gameStatus === "menu";
  const areModelsReady = useSceneModels(isMenu ? "level_main" : loadingLevel);
  useEffect(() => {
    if (showLevelPicker) void warmSceneModels(PLAYABLE_LEVEL_IDS[0]);
    if (gameStatus === "won" && nextLevelId) void warmSceneModels(nextLevelId);
  }, [showLevelPicker, gameStatus, nextLevelId]);

  // The title screen (logo + "press any key") shows until the player
  // dismisses it and the intro camera flight lands; only then does the main
  // menu HUD appear.
  const introFinished = useMainMenuIntroStore((state) => state.introFinished);
  // A returning player (e.g. back from the level editor) has already seen the
  // intro, so the title screen must not re-mount for them.
  const [isIntroMounted, setIsIntroMounted] = useState(
    () => !useMainMenuIntroStore.getState().introFinished
  );
  const handleIntroExited = useCallback(() => {
    setIsIntroMounted(false);
  }, []);

  const [controlsIntroOpen, setControlsIntroOpen] = useState(false);

  // Only ever shows once: closing it remembers in localStorage.
  useEffect(() => {
    if (gameStatus !== "playing") return;

    if (!hasSeenControlsIntro()) {
      setControlsIntroOpen(true);
    }
  }, [gameStatus]);

  const closeControlsIntro = useCallback(() => {
    markControlsIntroSeen();
    setControlsIntroOpen(false);
  }, []);

  const shaderGateKey = useMemo(() => {
    if (!isGameConfigLoaded || !isLevelConfigLoaded) {
      return null;
    }
    if (isMenu) {
      return "menu";
    }
    return `game-${activePlayableLevel}`;
  }, [activePlayableLevel, isGameConfigLoaded, isLevelConfigLoaded, isMenu]);

  const isGameReady =
    !session.isRunStarting &&
    isGameConfigLoaded &&
    (isMenu || isLevelConfigLoaded) &&
    areShadersReady &&
    areModelsReady;

  // Loading stays mounted while its text slides out.
  const {
    isShowing: isShowingLoading,
    isClosing: isClosingLoading,
    onExited: handleLoadingExited,
  } = useLoadingTransition(isGameReady);

  const loadingMessage = (() => {
    if (!isGameConfigLoaded) {
      return t("common.loadingGame");
    }
    if (!isMenu && !isLevelConfigLoaded) {
      return t("common.loadingLevel");
    }
    if (!areModelsReady) {
      return t("common.loadingModels");
    }
    return t("common.preparingGraphics");
  })();

  return (
    <PageWrapper>
      {isShowingLoading && (
        <HUDLoading
          message={loadingMessage}
          closing={isClosingLoading}
          onExited={handleLoadingExited}
        />
      )}

      {/* A failed load leaves `isLevelConfigLoaded` false forever, so the
          loading screen would never resolve; surface the error with a retry. */}
      {levelLoadError && !isLevelConfigLoaded && (
        <HUDLevelLoadError message={levelLoadError} onRetry={retryLevelLoad} />
      )}

      <KeyboardHandlingSystem onGameMenuEscape={gameMenuClose.startClose} />

      <AppCanvas testId="game-canvas">
        {/* Hidden stand-ins keep these selection-only programs in the scene
            graph so compileAsync covers them during the loading screen. */}
        <RangeFadeWallPrewarm />
        <FocusDimPrewarm />

        <PostFX />

        <BackgroundGameLoopSystem session={session} />

        {shaderGateKey !== null && (
          <ShaderReadyGate
            key={shaderGateKey}
            compileKey={shaderGateKey}
            onReadyChange={setAreShadersReady}
          />
        )}

        <SimulationClockProvider clock={session.clock}>
          <WaterClockProvider>
            <GameSessionSystem session={session}>
              <Suspense fallback={<HUDLoading message={loadingMessage} />}>
                {isGameConfigLoaded && isMenu && <MainMenuScene />}
                {isGameConfigLoaded && !isMenu && (
                  <GameScene
                    placeTower={placeTower}
                    gameStatus={gameStatus}
                    onSellTower={sellTower}
                    // Camera stays controllable while paused; only menu/intro/
                    // tab-hidden lock it.
                    shouldStopCamera={shouldLockCamera || controlsIntroOpen}
                  />
                )}

                {debug && (
                  <>
                    <Stats showPanel={0} className="top-[calc(100%-48px)]!" />
                    <Stats
                      showPanel={1}
                      className="top-[calc(100%-48px)]! bottom-0! left-20!"
                    />
                    <Stats
                      showPanel={2}
                      className="top-[calc(100%-48px)]! left-40!"
                    />
                  </>
                )}
              </Suspense>
            </GameSessionSystem>
          </WaterClockProvider>
        </SimulationClockProvider>
      </AppCanvas>

      {isGameReady && isMenu && (
        <>
          {isIntroMounted && <HUDMainMenuIntro onExited={handleIntroExited} />}
          {introFinished && (
            <HUDMainMenu
              onStartGameWithLevel={onStartGameWithLevel}
              onOpenLevelEditor={onOpenLevelEditor}
              onOpenTestingLevel={onOpenTestingLevel}
              onOpenStressLevel={onOpenStressLevel}
            />
          )}
        </>
      )}

      {isGameReady && !isMenu && (
        <>
          <HUDPauseOverlay gameStatus={gameStatus} />

          {/* Self-gates on health drops. */}
          <HUDBaseDamageFlash />

          <HudAnimationSystem />

          {(shouldDisableControls ? gameMenuClose.closing : true) && (
            <>
              <div>
                <HUDTowerShop money={money} />

                <HUDGameStats
                  health={baseHealth}
                  remainingEnemies={remainingEnemies}
                  gameStatus={gameStatus}
                  onStartWave={startWave}
                  onOpenGameMenu={openGameMenu}
                />

                {/* Self-gates on the active `IsBoss` entity. */}
                <HUDBossBar />

                {/* Self-gates on the active wave's boss; the "already
                    announced" state lives on the wave entity. */}
                <HUDBossWaveBanner />

                {/* Self-gates on viewport + scheme. */}
                <HUDMobileControls />
              </div>

              {/* Rendered unconditionally so it can play its exit animation. */}
              <HUDUpgradePanel onEnemyUpgradePick={onEnemyUpgradePick} />
            </>
          )}

          <HUDGameMenu
            gameStatus={gameStatus}
            close={gameMenuClose}
            onResume={closeGameMenu}
            onRestart={onRestart}
            onGoToMainMenu={onGoToMainMenu}
          />
        </>
      )}

      {/* Outside the !isMenu branch so a run ending with a "menu" status doesn't
          unmount it before the exit animation finishes. */}
      <HUDGameOver
        gameStatus={gameStatus}
        money={money}
        stats={getRunStats(world)}
        onRestart={onRestart}
        onGoToMainMenu={onGoToMainMenu}
        // The modal hides it on a defeat or the final level.
        onNextLevel={nextLevelId ? onStartNextLevel : undefined}
      />

      <HUDUpdateNotice gameStatus={gameStatus} />

      <HUDControlsIntroModal
        open={controlsIntroOpen}
        onClose={closeControlsIntro}
      />
    </PageWrapper>
  );
};
