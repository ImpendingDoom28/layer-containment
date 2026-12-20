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

  // The tower model URLs live in the game config (`towerTypes.<type>.model`),
  // which loads asynchronously, so they are only known once the config has
  // loaded. The loading screen waits for the models (the first visible frame
  // must be a fully-populated scene, not an empty board that fills in as the
  // models stream in): once `towerTypes` is available, kick off and await the
  // loads. The enemy models are already preloaded at boot (see
  // constants/models); the tower loads start here. `getAreModelsLoaded`
  // is a session singleton, so this resolves exactly once.
  const towerTypes = useGameStore(towerTypesSelector);
  useEffect(() => {
    if (!towerTypes) return;
    let active = true;
    const towerModelUrls = Object.values(towerTypes).map(
      (tower) => tower.model.url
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

  // The menu sub-views (settings, almanac, level picker) are open while no
  // run has started yet; the auto-reload below must not fire while one of
  // them is up, or it would close the view the player is interacting with.
  const showSettings = useGameStore(showSettingsSelector);
  const showAlmanac = useGameStore(showAlmanacSelector);
  const showLevelPicker = useGameStore(showLevelPickerSelector);

  const baseHealth = useBaseHealth();
  const world = useWorld();
  const entityIds = useEntityIds();
  const session = useMemo(
    () => createGameSession({ world, ...entityIds }),
    [world, entityIds]
  );

  // A fully-cached new version (the background update finished) reloads the
  // page into it as soon as the player is genuinely back in the plain main
  // menu — never mid-run, never while a menu sub-view (settings, almanac,
  // level picker) is open, and never while a run is starting — so an update
  // can never lose an in-progress run or close a view the player is in.
  const updateStatus = useUpdateStore(updateStatusSelector);
  useEffect(() => {
    const inPlainMenu =
      gameStatus === "menu" &&
      !showSettings &&
      !showAlmanac &&
      !showLevelPicker &&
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
    session,
  ]);

  // A start in flight when the page unmounts would otherwise resolve late and
  // mutate the shared world/stores from another route; invalidating it here
  // drops the stale load instead.
  useEffect(() => session.dispose, [session]);

  // Expose the session's simulation clock to DOM consumers outside the
  // Canvas (the HUD boss bar's phase countdown polls it via `useSimTimeRaf`).
  // Registered while a session exists, cleared on unmount.
  useEffect(() => {
    setSimClock(session.clock);
    return () => setSimClock(null);
  }, [session]);

  const gameMenuClose = useHeldClose();

  const { getRemainingEnemiesInWave, startWave } = session;

  const onStartGameWithLevel = useCallback(
    async (level: PlayableLevelId) => {
      // Commit the active level only once the run has actually started; a
      // failed load must not desync the picker from the session's level.
      try {
        await session.startRun(level);
        setActivePlayableLevel(level);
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

  // Show the controls intro when a run starts on the player's first visit.
  // It only ever shows once: closing it remembers itself in localStorage.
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

  // Loading stays mounted while its text slides out; only the finished
  // animation (or the reduced-motion path) unmounts it.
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

      {/* A failed level load leaves `isLevelConfigLoaded` false forever, so the
          loading screen would never resolve; surface the error with a retry
          instead. Shader compilation is preserved: the gate below still mounts
          (and re-compiles on a successful load) as soon as the level loads. */}
      {levelLoadError && !isLevelConfigLoaded && (
        <HUDLevelLoadError message={levelLoadError} onRetry={retryLevelLoad} />
      )}

      <KeyboardHandlingSystem onGameMenuEscape={gameMenuClose.startClose} />

      <AppCanvas testId="game-canvas">
        {/* Selection-indicator shader prewarm: the range wall (additive
                alpha-vertex-colour quads) and the focus dim (custom shader)
                only appear on a tower selection, so their programs would
                otherwise compile on the first selection and hitch that frame.
                Hidden stand-ins keep the programs in the scene graph so the
                ShaderReadyGate's compileAsync covers them during the loading
                screen (first selection, first placement preview, first dim). */}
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
                    // The camera stays controllable while paused so the held frame
                    // can be inspected from any angle; only menu, intro, and
                    // tab-hidden states lock it.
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

          {/* Red-tinted vignette flash when the base takes damage (paired
              with the base-damage camera punch). Self-gates on health drops. */}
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

                {/* Big boss bar for the level boss (waves 4, 8, 12, ...).
                    Self-gates on the active `IsBoss` entity. */}
                <HUDBossBar />

                {/* One-shot "BOSS WAVE" flash on boss-wave start. Self-gates
                    on the active wave's boss + the level boss; the
                    "already announced" state is recorded on the wave entity so
                    a game-menu remount does not replay it. */}
                <HUDBossWaveBanner />

                {/* Mobile scheme: on-screen D-pad for camera moves (no WASD
                    on touch screens). Self-gates on viewport + scheme. */}
                <HUDMobileControls />
              </div>

              {/*
                Rendered unconditionally so the panel can play its exit
                animation; it self-gates via the upgrade store and returns
                null when the gate is closed and no exit is in flight.
              */}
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

      {/*
        Rendered outside the !isMenu branch so a run that ends with a
        "menu" status (e.g. going to the main menu from the game-over
        screen) doesn't unmount it before the exit animation finishes; it
        self-gates on gameStatus and returns null otherwise.
      */}
      <HUDGameOver
        gameStatus={gameStatus}
        money={money}
        stats={getRunStats(world)}
        onRestart={onRestart}
        onGoToMainMenu={onGoToMainMenu}
        // Offered only on a win, when a next level exists (the modal hides it
        // on a defeat or the final level).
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
