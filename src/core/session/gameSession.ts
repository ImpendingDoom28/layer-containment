import type { AnyPlayableLevelId, PlayableLevelId } from "../../constants/playableLevels";
import {
  loadLevelConfigFile,
  type LevelConfigData,
} from "../configs/levelConfig";
import { loadDifficultyConfig } from "../configs/difficultyConfig";
import { applyDifficulty } from "../configs/difficultyTransform";
import { worldBaseActions } from "../ecs/actions/baseActions";
import { enemyActions } from "../ecs/actions/enemyActions";
import { runMoneyActions } from "../ecs/actions/moneyActions";
import { portalActions } from "../ecs/actions/portalActions";
import { questActions } from "../ecs/actions/questActions";
import { runActions } from "../ecs/actions/runActions";
import { statsActions } from "../ecs/actions/statsActions";
import { towerActions } from "../ecs/actions/towerActions";
import { waveActions } from "../ecs/actions/waveActions";
import { runApplyEffectSystem } from "../ecs/systems/applyEffectSystem";
import { runCorrupterAuraSystem } from "../ecs/systems/corrupterAuraSystem";
import { runDamageSystem } from "../ecs/systems/damageSystem";
import { runEventSink } from "../ecs/systems/eventSinkSystem";
import { runEnemyDeathSystem } from "../ecs/systems/enemyDeathSystem";
import { runEnemyMovementSystem } from "../ecs/systems/enemyMovementSystem";
import { runEnemyRegenerationSystem } from "../ecs/systems/enemyRegenerationSystem";
import { runEnemySplitSystem } from "../ecs/systems/enemySplitSystem";
import {
  runBaseDefeatSystem,
  runWinSystem,
} from "../ecs/systems/gameProcessSystem";
import { runMedicHealPulseSystem } from "../ecs/systems/medicHealPulseSystem";
import { runMoneySystem } from "../ecs/systems/moneySystem";
import { runPathSwapSystem } from "../ecs/systems/pathSwapSystem";
import { runQuestSystem } from "../ecs/systems/questSystem";
import { runPhaseSystem } from "../ecs/systems/phaseSystem";
import { runProjectiles } from "../ecs/systems/projectileSystem";
import { runSlowSystem } from "../ecs/systems/slowSystem";
import { runSpeedRampSystem } from "../ecs/systems/speedRampSystem";
import { runStatsSystem } from "../ecs/systems/statsSystem";
import { runWaveSystem } from "../ecs/systems/waveSystem";
import { isBase, requestBaseDefeat } from "../ecs/traits/base";
import { getLevelIndex, markLevelBeaten } from "../levelProgression";
import {
  baseDamageReceipt,
  enemyDodgedReceipt,
  enemyKilledReceipt,
  enemyReachedEndReceipt,
  gameOverReceipt,
  gameWonReceipt,
  projectileExplosionReceipt,
  projectileHitReceipt,
  towerFireReceipt,
  towerPlacedReceipt,
  towerSoldReceipt,
  uiActionDeniedReceipt,
  upgradeGateRequest,
  waveStartedReceipt,
} from "../ecs/traits/event";
import { IsEffect, spawnEffectRequest } from "../ecs/traits/effect";
import { IsRun, RunStatus } from "../ecs/traits/gameRun";
import { isDead } from "../ecs/traits/health";
import { IsWaveState } from "../ecs/traits/wave";
import { IsStats, RunEnded } from "../ecs/traits/stats";
import { getLevel } from "../ecs/selectors/level";
import { projectileActions } from "../ecs/actions/projectileActions";
import { useGameStore } from "../stores/useGameStore";
import { getMaxEntityId, useLevelStore } from "../stores/useLevelStore";
import { useSettingsStore } from "../stores/useSettingsStore";
import { useUpgradeGateStore } from "../stores/useUpgradeGateStore";
import { runSimulationPipeline } from "./simulationPipeline";
import { createSimClock } from "./simClock";
import { createTowerCombatSystem } from "./towerCombatSystem";
import type {
  GameSessionController,
  GameSessionDependencies,
  SimulationFrame,
} from "./types";
import type { Object3D } from "three";

export const createGameSession = ({
  world,
  getNextTowerId,
  ensureTowerIdAtLeast,
  getNextEnemyId,
  ensureEnemyIdAtLeast,
  getNextProjectileId,
  ensureProjectileIdAtLeast,
  loadLevel = loadLevelConfigFile,
}: GameSessionDependencies): GameSessionController => {
  let currentLevelId: AnyPlayableLevelId | null = null;
  let loadGeneration = 0;
  let isRunStarting = false;
  // The session's own simulation clock: the sim owns its time (pure TS),
  // driven by the R3F frame loop / the background-tick worker, read by the
  // sim and by DOM consumers (the HUD boss bar). Never scheduled by React.
  const clock = createSimClock();

  // Relay-adjusted tower stats are recomputed by the tower actions on every
  // change to the tower set (place / sell / remove / clear / level load), so
  // no per-world subscription is needed here.
  const towerCombat = createTowerCombatSystem(world, getNextProjectileId);

  const clearRunState = () => {
    // Sweep the previous run's pending event receipts before any fresh
    // per-run entities come up: the sink only drains them at the end of a
    // tick, so a boundary crossed mid-frame (startWave -> restartRun) would
    // otherwise leave receipts that the new run's first fold counts as its
    // own.
    for (const receipt of [
      enemyKilledReceipt,
      enemyReachedEndReceipt,
      enemyDodgedReceipt,
      towerFireReceipt,
      projectileHitReceipt,
      projectileExplosionReceipt,
      baseDamageReceipt,
      waveStartedReceipt,
      towerPlacedReceipt,
      towerSoldReceipt,
      gameWonReceipt,
      gameOverReceipt,
      upgradeGateRequest,
      uiActionDeniedReceipt,
    ]) {
      for (const entity of world.query(receipt)) {
        entity.destroy();
      }
    }

    projectileActions(world).clearProjectiles();
    towerCombat.reset();
    // Wave-owned run state is plain world data now: the per-run entities
    // (IsRun, the IsWave, the pending spawns, the portals) are torn down
    // here. Clearing the portals cascades to their spawns (`SpawnsFrom`
    // autoDestroy); the sweeps below cover the wave / build-phase entities
    // and any orphan spawns.
    runActions(world).endRun();
    portalActions(world).clearPortals();
    waveActions(world).resetWaveState();
    // The view-side gate mirror is scoped to the run: a fresh run (or a return
    // to the menu) must not reopen a gate the previous run left pending.
    useUpgradeGateStore.getState().resetGate();
    useLevelStore.getState().resetLevelState(world);
    getNextTowerId(true);
    getNextEnemyId(true);
    getNextProjectileId(true);
    // The wave system's derived view state (readiness, portal previews) lives
    // on the world now: the wave-state entity is torn down with the run, and
    // the next run's first tick reseeds it (readiness true, previews empty).
    for (const entity of world.query(IsWaveState)) {
      entity.destroy();
    }
    worldBaseActions(world).removeBase();

    for (const entity of world.query(IsEffect)) {
      entity.destroy();
    }
    for (const entity of world.query(spawnEffectRequest)) {
      entity.destroy();
    }
  };

  const startRun = async (levelId: AnyPlayableLevelId): Promise<boolean> => {
    const generation = ++loadGeneration;
    const loadStarted = loadLevel(levelId);

    // Flip the run state before the level load settles. The scene (and its
    // camera) mounts on gameStatus "playing", so the camera's first frames run
    // against the reset level store, exactly like the in-scene level load did
    // before this refactor. Awaiting the load first would let the camera mount
    // against the already-populated store and change its framing.
    clearRunState();
    isRunStarting = true;
    useGameStore.getState().startNewRun();

    let levelData: LevelConfigData;
    try {
      levelData = await loadStarted;
    } catch (error) {
      if (generation !== loadGeneration) return false;
      // The load failed after the scene was already mounted; fall back to the
      // menu instead of stranding the player in an empty game.
      isRunStarting = false;
      currentLevelId = null;
      statsActions(world).endRunStats();
      useGameStore.getState().resetGameState();
      useGameStore.getState().setGameStatus("menu");
      throw error;
    }
    if (generation !== loadGeneration) {
      // The load settled after the session was disposed or superseded; the run
      // was not applied, so report it to skip run-specific follow-up (e.g.
      // re-spawning the base with custom health on the now-stale world).
      return false;
    }

    const { tileSize, enemyTypes, enemyUpgrades } = useGameStore.getState();
    if (tileSize <= 0 || !enemyTypes || !enemyUpgrades) {
      isRunStarting = false;
      currentLevelId = null;
      useLevelStore.getState().resetLevelState(world);
      useGameStore.getState().resetGameState();
      useGameStore.getState().setGameStatus("menu");
      throw new Error("Cannot start a run before the game config is loaded.");
    }

    // The difficulty transform is applied here — the single seam between the
    // raw level config and the run: the tier's multipliers scale the level's
    // economy/HQ health/boss/quests and the enemy catalog, and the level store
    // publishes the scaled slice to the world. The settings store is the
    // source of the chosen tier (the level picker and the Settings section
    // both write it).
    const difficultyId = useSettingsStore.getState().difficulty;
    const difficultyConfigs = await loadDifficultyConfig();
    if (generation !== loadGeneration) return false;
    const {
      levelData: scaledLevelData,
      enemyTypes: scaledEnemyTypes,
      enemyUpgrades: scaledEnemyUpgrades,
      fullRefund,
    } = applyDifficulty(levelData, enemyTypes, enemyUpgrades, difficultyConfigs[difficultyId]);
    levelData = scaledLevelData;

    isRunStarting = false;
    currentLevelId = levelId;
    statsActions(world).startRunStats();
    questActions(world).startRunQuests();
    // The per-run game entity (the win requests land on it) and the `IsLevel`
    // entity every sim system reads.
    runActions(world).startRun();
    // The run's money balance rides the run entity too (the level store no
    // longer mirrors it); the starting grant is stamped here, before the
    // level data loads, so the first frame always has a balance.
    runMoneyActions(world).startRunMoney(levelData.startingMoney);
    useLevelStore
      .getState()
      .initializeLevelState(world, levelData, tileSize, {
        enemyTypes: scaledEnemyTypes,
        enemyUpgrades: scaledEnemyUpgrades,
        fullRefund,
      });
    // Each counter is reset by `clearRunState` (and the in-scene level store's
    // `resetLevelState`) before the level loads, so the freshly loaded level's
    // pre-placed towers, enemies, and projectiles — which take ids 1..N in
    // level order — must push every counter past them. Without this, the first
    // player-placed tower (or fired projectile) reuses a pre-placed id, so
    // selecting or shooting one tower hits the other.
    ensureTowerIdAtLeast(getMaxEntityId(levelData.towers) + 1);
    ensureEnemyIdAtLeast(getMaxEntityId(levelData.enemies) + 1);
    ensureProjectileIdAtLeast(getMaxEntityId(levelData.projectiles) + 1);
    worldBaseActions(world).spawnBase(levelData.startingHealth);
    // One portal entity per path (the pending spawns' `SpawnsFrom` targets);
    // the path count is the level's static data (the `IsLevel` entity).
    const level = getLevel(world);
    const pathCount = level ? level.pathWaypoints.length : 0;
    for (let i = 0; i < pathCount; i++) {
      portalActions(world).spawnPortal(i);
    }
    return true;
  };

  const restartRun = async (): Promise<boolean> => {
    if (!currentLevelId) return false;
    return startRun(currentLevelId);
  };

  const endRun = () => {
    loadGeneration += 1;
    currentLevelId = null;
    isRunStarting = false;
    clearRunState();
    statsActions(world).endRunStats();
    questActions(world).endRunQuests();
    useGameStore.getState().resetGameState();
    useGameStore.getState().setGameStatus("menu");
  };

  const dispose = () => {
    loadGeneration += 1;
    isRunStarting = false;
    currentLevelId = null;
    clock.dispose();
  };

  const foldStats = () => {
    runStatsSystem(world);
    for (const entity of world.query(IsStats, RunEnded)) {
      entity.remove(RunEnded);
    }
  };

  const systems = {
    applySlow: (time: number) => runSlowSystem(world, time),
    applyPhase: (time: number) => runPhaseSystem(world, time),
    applyEffects: () => runApplyEffectSystem(world),
    settleEnemyDeaths: (time: number) => runEnemyDeathSystem(world, time),
    splitEnemies: () => runEnemySplitSystem(world, getNextEnemyId),
    pathSwap: (time: number) =>
      runPathSwapSystem(world, { simulationTimeSeconds: time }),
    speedRamp: () => runSpeedRampSystem(world),
    moveEnemies: (frame: SimulationFrame) =>
      runEnemyMovementSystem(
        world,
        frame.deltaSeconds,
        frame.simulationTimeSeconds,
        {
          onEnemyReachEnd: (enemyId) =>
            enemyActions(world).removeEnemy(enemyId, true),
          canFinish: frame.canResolveGameplay,
        }
      ),
    regenEnemies: (time: number) => runEnemyRegenerationSystem(world, time),
    healEnemies: (time: number) => runMedicHealPulseSystem(world, time),
    corrupterAura: () => runCorrupterAuraSystem(world),
    fireTowers: towerCombat.tick,
    updateProjectiles: (frame: SimulationFrame) =>
      runProjectiles(
        world,
        frame,
        // The hit threshold is the view's reach radius: a projectile counts
        // as arrived when it is within this world distance of the target's
        // strike point. The beam duration is the instant beam line's display
        // time (the view's beam mesh holds it for that long).
        { hitThreshold: 0.3, beamDuration: 0.15 }
      ),
    updateWaves: (frame: SimulationFrame) =>
      runWaveSystem(world, frame, getNextEnemyId),
    foldMoney: () => runMoneySystem(world),
    // Resolves the win the wave system requested this pass (same tick the
    // completion budget elapses — see `resolveWin` in the pipeline). The
    // resolvers gate on the game store's live status (not the frame's), so a
    // same-pass win still blocks a same-pass defeat resolution. A resolved win
    // on a playable level records it as beaten, which unlocks the next level
    // in the picker (the level-progress flag; non-playable levels are skipped).
    // The record is only written when the win actually resolves: the run's
    // live status is "playing" before the resolver and "won" after it — a run
    // started above the stored index must not advance the record on its first
    // tick (the build-phase run is "playing" with no win request), including a
    // run the player later loses.
    resolveWin: () => {
      const before = world.queryFirst(IsRun)?.get(RunStatus) ?? "menu";
      runWinSystem(world);
      const after = world.queryFirst(IsRun)?.get(RunStatus) ?? "menu";
      if (before === "playing" && after === "won" && currentLevelId) {
        const index = getLevelIndex(currentLevelId as PlayableLevelId);
        if (index >= 0) markLevelBeaten(index);
      }
    },
    resolveBaseDefeat: () => runBaseDefeatSystem(world),
    applyDamage: () => runDamageSystem(world),
    requestBaseDefeat: () => {
      const base = world.queryFirst(isBase, isDead);
      if (base && !base.has(requestBaseDefeat)) base.add(requestBaseDefeat);
    },
    foldStats,
    // The quest counters are folded from the just-folded stats and this
    // frame's event receipts, then the receipts are drained onto the bus.
    // Both run every tick (outside the gameplay guard) so build-phase tower
    // place/sell receipts and pause-adjacent end states settle within a frame.
    foldQuests: () => runQuestSystem(world),
    eventSink: () => runEventSink(world),
  };

  const tick = (frame: SimulationFrame) => {
    runSimulationPipeline(frame, systems);
  };

  return {
    clock,
    startRun,
    restartRun,
    endRun,
    tick,
    startWave: () => waveActions(world).startWave(),
    getRemainingEnemiesInWave: () =>
      waveActions(world).getRemainingEnemiesInWave(),
    get isRunStarting() {
      return isRunStarting;
    },
    dispose,
    // The render layer's bridges now go through the tower actions, which
    // write the live turret node into the `TurretNodeRef` trait and toggle
    // the `IsDeploying` tag — sim and view share the world as the only
    // communication channel.
    registerTurretNode: (towerId: number, node: Object3D | null) =>
      towerActions(world).registerTurretNode(towerId, node),
    hasTowerTarget: (towerId: number) =>
      towerActions(world).hasTowerTarget(towerId),
    markTowerDeploying: (towerId: number, deploying: boolean) =>
      towerActions(world).markTowerDeploying(towerId, deploying),
  };
};
