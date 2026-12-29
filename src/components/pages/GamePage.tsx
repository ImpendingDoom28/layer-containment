import { FC, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWorld } from "koota/react";
import { Stats } from "@react-three/drei";

import { GameScene } from "../scenes/game/GameScene";
import { MainMenuScene } from "../scenes/mainMenu/MainMenuScene";
import { FocusDimPrewarm } from "../entities/effects/FocusDim";
import { RangeFadeWallPrewarm } from "../entities/effects/RangeFadeWall";
import { HUDTowerShop } from "../hud/HUDTowerShop";
import { HudAnimationSystem } from "../hud/HudAnimationSystem";
import { HUDGameStats } from "../hud/HUDGameStats";
import { HUDBossBar } from "../hud/HUDBossBar";
import { HUDBossWaveBanner } from "../hud/HUDBossWaveBanner";
import { HUDGameOver } from "../hud/HUDGameOver";
import { HUDMainMenu } from "../hud/main/HUDMainMenu";
import { HUDMainMenuIntro } from "../hud/main/HUDMainMenuIntro";
import { HUDGameMenu } from "../hud/HUDGameMenu";
import { HUDControlsIntroModal } from "../hud/HUDControlsIntroModal";
import { HUDUpdateNotice } from "../hud/HUDUpdateNotice";
import { HUDUpgradePanel } from "../hud/HUDUpgradePanel";
import { HUDPauseOverlay } from "../hud/HUDPauseOverlay";
import { HUDBaseDamageFlash } from "../hud/HUDBaseDamageFlash";
import { HUDMobileControls } from "../hud/HUDMobileControls";
import { HUDLoading } from "../hud/HUDLoading";
import { HUDLevelLoadError } from "../hud/HUDLevelLoadError";
import { KeyboardHandlingSystem } from "../systems/KeyboardHandlingSystem";
import { PostFX } from "../scenes/shared/PostFX";
import { ShaderReadyGate } from "../systems/ShaderReadyGate";
import { BackgroundGameLoopSystem } from "../systems/BackgroundGameLoopSystem";
import { setSimClock } from "../../core/contexts/simTimeBridge";
import {
  PLAYABLE_LEVEL_IDS,
  type PlayableLevelId,
} from "../../constants/playableLevels";
import { useGameSystem } from "../../core/hooks/useGameSystem";
import { useBaseHealth } from "../../core/hooks/useBaseHealth";
import { useLevelSystem } from "../../core/hooks/useLevelSystem";
import { useUpgradesSystem } from "../../core/hooks/useUpgradesSystem";
import { useHeldClose } from "../../core/hooks/useHeldClose";
import { useLoadingTransition } from "../../core/hooks/useLoadingTransition";
import { useMenuParallax } from "../../core/hooks/useMenuParallax";
import {
  hasSeenControlsIntro,
  markControlsIntroSeen,
} from "../../core/hasSeenControlsIntro";
import { PageWrapper } from "./PageWrapper";
import { getAreModelsLoaded } from "../../constants/models";
import { useMainMenuIntroStore } from "../../core/stores/useMainMenuIntroStore";

import {
  updateStatusSelector,
  useUpdateStore,
} from "../../core/pwa/useUpdateStore";
import { getRunStats } from "../../core/ecs/selectors/runStats";
import { SimulationClockProvider } from "../../core/contexts/SimulationClockContext";
import {
  showAlmanacSelector,
  showLevelPickerSelector,
  showProfilesSelector,
  showSettingsSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { WaterClockProvider } from "../../core/contexts/WaterClockContext";
import { useEntityIds } from "../../core/contexts/EntityIdContext";
import { createGameSession } from "../../core/session/gameSession";
import { GameSessionSystem } from "../systems/GameSessionSystem";
import { AppCanvas } from "../scenes/shared/AppCanvas";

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
  const [areShadersReady, setAreShadersReady] = useState(false);
  const [areModelsReady, setAreModelsReady] = useState(false);

  useMenuParallax();

  // The tower model URLs live in the async game config; the loading screen waits
  // so the first visible frame is fully populated.
  const towerTypes = useGameStore(towerTypesSelector);
  useEffect(() => {
    if (!towerTypes) return;
    let active = true;
    const towerModelUrls = Object.values(towerTypes).flatMap((tower) =>
      tower.model.lod
        ? [tower.model.url, tower.model.lod.mid, tower.model.lod.low]
        : [tower.model.url]
    );
    getAreModelsLoaded(towerModelUrls).then(() => {
      if (active) setAreModelsReady(true);
    });
    return () => {
      active = false;
    };
  }, [towerTypes]);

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
  const entityIds = useEntityIds();
  const session = useMemo(
    () => createGameSession({ world, ...entityIds }),
    [world, entityIds]
  );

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

  // The title screen (logo + "press any key") shows until the player
  // dismisses it and the intro camera flight lands; only then does the main
  // menu HUD appear.
  const introFinished = useMainMenuIntroStore(
    (state) => state.introFinished
  );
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

        <SimulationClockProvider>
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
