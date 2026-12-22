/**
 * Performance stress-test scene: the full game scene on the generated "stress"
 * level (64x64 tiles, 4 serpentine paths, 150 pre-placed towers, 500 water
 * bodies, 20 waves / ~4,260 enemies), run unattended in a loop. The camera is
 * pinned at the far map end so the whole board renders in one frame; the scene
 * only mounts after every model has loaded (no fallback primitives). Mounted
 * from the `/stress` route and the `stress/index.stress.html` profiling entry.
 */
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Stats } from "@react-three/drei";
import { useTranslation } from "react-i18next";
import { useActions, useWorld } from "koota/react";

import { AppCanvas } from "../shared/AppCanvas";
import { GameScene } from "../game/GameScene";
import { ShaderReadyGate } from "../../systems/ShaderReadyGate";
import { GameSessionSystem } from "../../systems/GameSessionSystem";
import { getAreModelsLoaded } from "../../../constants/models";
import { worldBaseActions } from "../../../core/ecs/actions/baseActions";
import { useEntityIds } from "../../../core/contexts/EntityIdContext";
import { SimulationClockProvider } from "../../../core/contexts/SimulationClockContext";
import { WaterClockProvider } from "../../../core/contexts/WaterClockContext";
import { useGameSystem } from "../../../core/hooks/useGameSystem";
import { useLevelSystem } from "../../../core/hooks/useLevelSystem";
import { createGameSession } from "../../../core/session/gameSession";
import {
  towerTypesSelector,
  useGameStore,
} from "../../../core/stores/useGameStore";
import { settleModelStatuses } from "./modelSettlement";
import { StressOverlay } from "./components/StressOverlay";
import { StressStatsCollector } from "./components/StressStatsCollector";
import { FrameStats } from "./types/frameStats";
import { StressCameraRig } from "./components/StressCameraRig";
import { StressAutoDriver } from "./components/StressAutoDriver";
import { StressDebugBridge } from "./components/StressDebugBridge";

const STRESS_LEVEL_ID = "stress" as const;
const STRESS_BASE_HEALTH = 1_000_000;

// Extra settle window after the shared load promise resolves (which caps at
// 15s): a load still in flight at the cap is not a fallback yet. A model still
// pending when this window closes, or settled to an error, marks the run invalid.
const MODEL_SETTLE_EXTRA_MS = 60_000;
const MODEL_SETTLE_POLL_MS = 250;
// Bound on consecutive failed level loads: a rejected start resets the game
// config, which the hook reloads, re-arming the start effect — without a bound
// a failing load retries forever.
const MAX_START_RETRIES = 3;

const createFrameStats = (): FrameStats => ({
  fps: 0,
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
  programs: 0,
  frameCount: 0,
  frameTime: 0,
  windowFps: 0,
  windowFrameMs: 0,
  windowDrawCalls: 0,
  windowTriangles: 0,
  windowPrograms: 0,
  windowElapsed: 0,
  windowFrames: 0,
  windowTime: 0,
  windowCallSum: 0,
  windowTriSum: 0,
  windowProgSum: 0,
  windowDone: false,
  modelsSettled: false,
  runValid: true,
});

const resetMetricsWindow = (s: FrameStats) => {
  s.windowFps = 0;
  s.windowFrameMs = 0;
  s.windowDrawCalls = 0;
  s.windowTriangles = 0;
  s.windowPrograms = 0;
  s.windowElapsed = 0;
  s.windowFrames = 0;
  s.windowTime = 0;
  s.windowCallSum = 0;
  s.windowTriSum = 0;
  s.windowProgSum = 0;
  s.windowDone = false;
};

export const StressLevelScene = () => {
  const { t } = useTranslation();
  const [runCount, setRunCount] = useState(0);
  const [startFailed, setStartFailed] = useState(false);
  const startFailuresRef = useRef(0);
  const [areShadersReady, setAreShadersReady] = useState(false);
  // The heavy scene must not render before every 3D model (all 5 enemy types,
  // the base, and all 6 tower types from the game config) has loaded: while a
  // GLB is still streaming, `ModelLoader` shows a primitive placeholder. Gating
  // on `getAreModelsLoaded` (the same mechanism `GamePage` uses) means the first
  // rendered frame is a fully-populated scene with no fallback primitives.
  const [areModelsReady, setAreModelsReady] = useState(false);
  const statsRef = useRef<FrameStats>(createFrameStats());
  // Mirrors areShadersReady so the collector knows when averaging can start.
  const readyRef = useRef(false);
  const runValidRef = useRef(true);

  const handleReadyChange = useCallback((ready: boolean) => {
    readyRef.current = ready;
    setAreShadersReady(ready);
  }, []);

  // Tower model URLs live in the async game config; enemy/base models are
  // preloaded at boot (constants/models).
  const towerTypes = useGameStore(towerTypesSelector);
  useEffect(() => {
    if (!towerTypes) return;
    let active = true;
    const towerModelUrls = Object.values(towerTypes).flatMap((tower) =>
      tower.model.lod
        ? [tower.model.url, tower.model.lod.mid, tower.model.lod.low]
        : [tower.model.url]
    );
    getAreModelsLoaded(towerModelUrls).then(async () => {
      if (!active) return;
      // Keep checking the actual cache entries until every model has settled —
      // a run on primitive fallbacks is not a valid baseline.
      const valid = await settleModelStatuses(
        towerModelUrls,
        MODEL_SETTLE_EXTRA_MS,
        MODEL_SETTLE_POLL_MS
      );
      if (!active) return;
      setAreModelsReady(true);
      statsRef.current.modelsSettled = true;
      runValidRef.current = valid;
      statsRef.current.runValid = valid;
    });
    return () => {
      active = false;
    };
  }, [towerTypes]);

  const { gameStatus, isGameConfigLoaded } = useGameSystem();
  const { sellTower, isLevelConfigLoaded } = useLevelSystem();

  const world = useWorld();
  const entityIds = useEntityIds();
  const session = useMemo(
    () => createGameSession({ world, ...entityIds }),
    [world, entityIds]
  );
  // Leaving the scene tears down the whole run and invalidates in-flight starts.
  useEffect(() => session.endRun, [session]);

  const { spawnBase } = useActions(worldBaseActions);

  // Must be referentially stable: an inline `() => {}` would defeat `Grid`'s
  // memo and re-render all 4096 tile meshes per kill.
  const onPlaceTowerNoop = useCallback(() => {
    /* stress level is fully pre-built; placement is disabled */
  }, []);

  const beginRun = useCallback(() => {
    // Bump base health to the stress value so the run never ends from leaks.
    // `applied === false` means the load was invalidated (unmounted mid-load):
    // don't clobber the world's base with a stale stress base.
    void session
      .startRun(STRESS_LEVEL_ID)
      .then((applied) => {
        if (!applied) return;
        startFailuresRef.current = 0;
        spawnBase(STRESS_BASE_HEALTH);
      })
      .catch((error) => {
        console.error("Failed to start the stress run.", error);
        // Rejected start re-arms the start effect; give up after a bounded
        // number of consecutive failures instead.
        startFailuresRef.current += 1;
        if (startFailuresRef.current >= MAX_START_RETRIES) {
          setStartFailed(true);
        }
      });
  }, [session, spawnBase]);

  // No started-once guard: on a remount (StrictMode) the effect must be able to
  // start again; in-flight starts are invalidated by the cleanup.
  useEffect(() => {
    if (!isGameConfigLoaded || startFailed) return;
    beginRun();
  }, [isGameConfigLoaded, startFailed, beginRun]);

  const restart = useCallback(() => {
    void session
      .restartRun()
      .then((applied) => {
        // `false`: no run to restart or load invalidated — don't re-spawn the
        // 1M HP base on top of the world the route now holds.
        if (!applied) return;
        spawnBase(STRESS_BASE_HEALTH);
      })
      .catch((error) => {
        console.error("Failed to restart the stress run.", error);
      });
    resetMetricsWindow(statsRef.current);
    setRunCount((c) => c + 1);
  }, [session, spawnBase]);

  const loadingMessage = !isGameConfigLoaded
    ? "Loading game config..."
    : isLevelConfigLoaded
      ? areModelsReady
        ? "Preparing graphics..."
        : "Loading models..."
      : "Loading stress level...";

  return (
    <div className="fixed inset-0">
      <AppCanvas testId="game-canvas">
        <ShaderReadyGate
          key={
            isGameConfigLoaded && isLevelConfigLoaded && areModelsReady
              ? `stress-${STRESS_LEVEL_ID}`
              : "stress-loading"
          }
          compileKey={
            isGameConfigLoaded && isLevelConfigLoaded && areModelsReady
              ? `stress-${STRESS_LEVEL_ID}`
              : "stress-loading"
          }
          onReadyChange={handleReadyChange}
        />
        <StressStatsCollector
          statsRef={statsRef}
          readyRef={readyRef}
          runValidRef={runValidRef}
        />
        <StressDebugBridge />

        {isGameConfigLoaded && isLevelConfigLoaded && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-40 grid place-items-center text-sm text-gray-300">
                {loadingMessage}
              </div>
            }
          >
            <StressCameraRig />
            {areModelsReady && (
              // Without WaterClockProvider the water clock falls back to a
              // frozen uniform and the 500 water bodies are static.
              <WaterClockProvider>
                <SimulationClockProvider>
                  <GameSessionSystem session={session}>
                    <GameScene
                      placeTower={onPlaceTowerNoop}
                      gameStatus={gameStatus}
                      onSellTower={sellTower}
                      // Hard-lock the camera: passing this through would let
                      // GameCamera pull the (0, 40, 80) vantage back inside the
                      // field, breaking the baseline numbers.
                      shouldStopCamera
                    />
                  </GameSessionSystem>
                </SimulationClockProvider>
              </WaterClockProvider>
            )}
            <Stats showPanel={0} className="top-[calc(100%-48px)]!" />
            <Stats
              showPanel={1}
              className="top-[calc(100%-48px)]! bottom-0! left-20!"
            />
            <Stats showPanel={2} className="top-[calc(100%-48px)]! left-40!" />
            <StressAutoDriver startWave={session.startWave} restart={restart} />
          </Suspense>
        )}
      </AppCanvas>

      <StressOverlay statsRef={statsRef} runCount={runCount} />

      {/* Outside the canvas gate: a failed level load leaves
          `isLevelConfigLoaded` false forever, so the in-canvas loading
          message would never show the failure. */}
      {startFailed && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center">
          <div className="rounded-md bg-black/70 px-4 py-3 text-sm text-red-300">
            {t("stressLevel.loadFailed")}
          </div>
        </div>
      )}

      {!areShadersReady && (
        <div className="pointer-events-none fixed bottom-3 right-3 z-50 rounded-md bg-black/70 px-3 py-2 text-[12px] text-gray-300">
          compiling shaders…
        </div>
      )}
    </div>
  );
};
