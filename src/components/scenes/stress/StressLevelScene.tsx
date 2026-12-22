/**
 * The performance stress-test scene: the full game scene on the generated
 * "stress" level, run unattended.
 *
 *   - 64x64 grid (4096 shader-compiled tiles)
 *   - 4 portals: one serpentine path per 32x32 quadrant (4 end buildings)
 *   - 150 pre-placed towers of all 6 types (incl. relay / chain / laser)
 *   - 500 one-tile animated water bodies (two shades, shared materials)
 *   - 20 waves, ~4,260 enemies total (all 5 enemy types, incl. splitter)
 *
 * To maximize GPU/CPU stress the camera is pinned at the far end of the map so
 * the entire board renders in a single frame, and the scene only mounts after
 * every 3D model has loaded (no primitive fallbacks are ever shown).
 *
 * The run is fully unattended:
 *   - base health is set very high so the run never ends from leaks
 *   - enemy upgrade gates auto-pick the first option
 *   - the next wave auto-starts as soon as it is ready
 *   - when the run is won it restarts, looping forever
 *
 * A DOM overlay on the right side (vertically centred) shows live FPS, draw
 * calls, triangles, wave and entity counts; drei's three-panel Stats sits
 * along the bottom.
 *
 * Mounted from two places:
 *   - the main app's `/stress` route (hidden behind `?m=debug`)
 *   - the dedicated `stress/index.stress.html` entry (used by the profiling
 *     scripts and the `test:e2e:stress` suite)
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

/**
 * How long to keep waiting for models to settle *after* the shared load
 * promise resolves (which itself caps at 15s). A load still in flight when the
 * promise hits its cap is not a fallback yet — the scene keeps rendering it in.
 * Only a model that is still pending when this extra window closes (a stalled
 * download) or that settled to an error marks the run invalid.
 */
const MODEL_SETTLE_EXTRA_MS = 60_000;
/** Poll interval for the model-settlement check. */
const MODEL_SETTLE_POLL_MS = 250;
/**
 * How many consecutive failed level loads to tolerate before giving up on the
 * stress run. A *rejected* start (level load failure) resets the game config —
 * `isGameConfigLoaded` flips to false — which the config hook then reloads back
 * to true, re-arming the start effect. Without a bound, the same failing load
 * would retry forever. A successful start resets the counter, so a run that
 * starts fine and later remounts (React StrictMode) still restarts.
 */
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
  // Mirrors areShadersReady in a ref so the frame loop (collector) can tell
  // when the heavy scene is actually rendering and start averaging.
  const readyRef = useRef(false);
  // Mirrors `runValid` (all models actually finished loading) so the collector
  // can skip the average window for an invalid run.
  const runValidRef = useRef(true);

  const handleReadyChange = useCallback((ready: boolean) => {
    readyRef.current = ready;
    setAreShadersReady(ready);
  }, []);

  // The tower model URLs live in the game config (`towerTypes.<type>.model`),
  // which loads asynchronously, so they are only known once the config has
  // loaded. The enemy + base models are preloaded at boot (see
  // constants/models); the tower loads start here. `getAreModelsLoaded` is a
  // session singleton, so this resolves exactly once.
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
      // The shared promise can resolve at its 15s cap while a model is still
      // streaming (and `GamePage` keeps rendering on placeholders in that
      // case), so the stress harness keeps checking the actual cache entries
      // until every model has settled — loaded or failed — and only then
      // mounts the scene and opens the metrics window. A run that settles on
      // primitive fallbacks is not a valid baseline, so its window is
      // skipped (reported MODELS invalid).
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
  // Leaving the scene (back to the menu, or the standalone entry unmounting)
  // tears down the whole run: it clears the stress run's base and stats,
  // resets the game/level stores, and puts `gameStatus` back to "menu" so the
  // main app's `GamePage` renders the menu instead of the (unmounted)
  // gameplay. `endRun` also invalidates every in-flight start, so a plain
  // `dispose` is not needed here.
  useEffect(() => session.endRun, [session]);

  const { spawnBase } = useActions(worldBaseActions);

  // The stress level is fully pre-built and placement is disabled, so this is
  // a stable no-op. It must be referentially stable: StressTestGame re-renders
  // on every enemy kill/spawn (money / activeEffects subscriptions), and an
  // inline `() => {}` here would give `Grid` a new prop each time, defeating
  // its memo and re-rendering all 4096 tile meshes per kill.
  const onPlaceTowerNoop = useCallback(() => {
    /* stress level is fully pre-built; placement is disabled */
  }, []);

  const beginRun = useCallback(() => {
    // startRun clears the run state and spawns the base with the level's own
    // starting health; bump it to the stress value afterwards so the run never
    // ends from leaks. It resolves `false` when the load was invalidated
    // before the run applied (scene unmounted mid-load), in which case the
    // world's base — now owned by whoever takes over the route — must not be
    // clobbered by a stale stress base.
    void session
      .startRun(STRESS_LEVEL_ID)
      .then((applied) => {
        if (!applied) return;
        // A successful start resets the failure budget, so a run that starts
        // fine and later remounts (React StrictMode) gets a fresh budget.
        startFailuresRef.current = 0;
        spawnBase(STRESS_BASE_HEALTH);
      })
      .catch((error) => {
        console.error("Failed to start the stress run.", error);
        // A rejected start resets the game config, and the config hook then
        // reloads it to `true`, re-arming the start effect below — a load
        // that keeps failing would retry forever. Give up after a bounded
        // number of consecutive failures instead (the scene shows a
        // terminal message; reloading the page restores the full budget).
        startFailuresRef.current += 1;
        if (startFailuresRef.current >= MAX_START_RETRIES) {
          setStartFailed(true);
        }
      });
  }, [session, spawnBase]);

  // Start the unattended run once the game config is loaded, unless the run of
  // failed level loads has already exhausted the retry budget (see beginRun).
  // No started-once guard: the unmount cleanup ends the run and resets the
  // config, so on a remount (e.g. React StrictMode's simulated unmount) the
  // effect must be able to start the run again. In-flight starts are
  // invalidated by the cleanup, so a double start cannot leak.
  useEffect(() => {
    if (!isGameConfigLoaded || startFailed) return;
    beginRun();
  }, [isGameConfigLoaded, startFailed, beginRun]);

  const restart = useCallback(() => {
    void session
      .restartRun()
      .then((applied) => {
        // `restartRun` resolves `false` when there is no run to restart
        // (`currentLevelId` is null, e.g. after a failed initial start) or the
        // load was invalidated before the run applied — in both cases the
        // 1M HP base must not be re-spawned on top of whatever world the
        // route now holds.
        if (!applied) return;
        spawnBase(STRESS_BASE_HEALTH);
      })
      .catch((error) => {
        console.error("Failed to restart the stress run.", error);
      });
    // Re-arm the 30s averaging window for the new run.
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
              // WaterClockProvider drives the shared ripple uniform every
              // frame, which is what animates the 500 water bodies; without it
              // `useWaterClock` falls back to a frozen uniform and the water
              // is static.
              <WaterClockProvider>
                <SimulationClockProvider>
                  <GameSessionSystem session={session}>
                    <GameScene
                      placeTower={onPlaceTowerNoop}
                      gameStatus={gameStatus}
                      onSellTower={sellTower}
                      // Hard-lock the camera for the whole baseline run: while
                      // the game is "playing", `shouldStopMovement` is false, so
                      // passing it through would let GameCamera's frame seat its
                      // fixed top-down rig over the field and pull the rig's
                      // (0, 40, 80) vantage back inside the field, breaking the
                      // documented end-of-map view and the baseline numbers.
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

      {/* Rendered outside the canvas gate: a failed level load leaves
          `isLevelConfigLoaded` false forever, so the in-canvas loading
          message (gated on it) would never show the failure. */}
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
