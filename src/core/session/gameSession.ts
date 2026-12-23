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
import {
  saveDifficultySelector,
  useSaveStore,
} from "../stores/useSaveStore";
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
  // The sim owns its time (pure TS); driven by the frame loop / background worker.
  const clock = createSimClock();

  const towerCombat = createTowerCombatSystem(world, getNextProjectileId);

  const clearRunState = () => {
    // Sweep pending receipts before fresh entities come up: a boundary
    // crossed mid-frame would otherwise leave receipts the new run counts as
    // its own.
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
    // Clearing portals cascades to their spawns (`SpawnsFrom` autoDestroy).
    runActions(world).endRun();
    portalActions(world).clearPortals();
    waveActions(world).resetWaveState();
    useUpgradeGateStore.getState().resetGate();
    useLevelStore.getState().resetLevelState(world);
    getNextTowerId(true);
    getNextEnemyId(true);
    getNextProjectileId(true);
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

    // Flip the run state before the load settles: the camera mounts on
    // gameStatus "playing" against the reset level store. Awaiting the load
    // first would change its framing.
    clearRunState();
    isRunStarting = true;
    useGameStore.getState().startNewRun();

    let levelData: LevelConfigData;
    try {
      levelData = await loadStarted;
    } catch (error) {
      if (generation !== loadGeneration) return false;
      // Fall back to the menu instead of stranding the player.
      isRunStarting = false;
      currentLevelId = null;
      statsActions(world).endRunStats();
      useGameStore.getState().resetGameState();
      useGameStore.getState().setGameStatus("menu");
      throw error;
    }
    if (generation !== loadGeneration) {
      // The session was disposed or superseded; skip run-specific follow-up.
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

    // The single seam between the raw level config and the run.
    const difficultyId = saveDifficultySelector(useSaveStore.getState());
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
    runActions(world).startRun();
    // Stamped before the level data loads so the first frame has a balance.
    runMoneyActions(world).startRunMoney(levelData.startingMoney);
    useLevelStore
      .getState()
      .initializeLevelState(world, levelData, tileSize, {
        enemyTypes: scaledEnemyTypes,
        enemyUpgrades: scaledEnemyUpgrades,
        fullRefund,
      });
    // Push counters past the pre-placed ids (1..N in level order), or the
    // first player-placed tower would reuse a pre-placed id.
    ensureTowerIdAtLeast(getMaxEntityId(levelData.towers) + 1);
    ensureEnemyIdAtLeast(getMaxEntityId(levelData.enemies) + 1);
    ensureProjectileIdAtLeast(getMaxEntityId(levelData.projectiles) + 1);
    worldBaseActions(world).spawnBase(levelData.startingHealth);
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
        // hitThreshold is the view's reach radius; beamDuration is the
        // instant beam line's display time.
        { hitThreshold: 0.3, beamDuration: 0.15 }
      ),
    updateWaves: (frame: SimulationFrame) =>
      runWaveSystem(world, frame, getNextEnemyId),
    foldMoney: () => runMoneySystem(world),
    // The record is only written when the win actually resolves (status goes
    // "playing" → "won"), so a build-phase run never advances it.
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
    // Runs every tick (outside the gameplay guard) so build-phase receipts
    // settle within a frame.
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
    registerTurretNode: (towerId: number, node: Object3D | null) =>
      towerActions(world).registerTurretNode(towerId, node),
    hasTowerTarget: (towerId: number) =>
      towerActions(world).hasTowerTarget(towerId),
    markTowerDeploying: (towerId: number, deploying: boolean) =>
      towerActions(world).markTowerDeploying(towerId, deploying),
  };
};
