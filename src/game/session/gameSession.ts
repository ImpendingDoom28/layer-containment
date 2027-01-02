import { armReveal, advanceReveal } from "../ecs/systems/revealSystem";
import { createLoadGuard } from "./loadGuard";
import type { AnyPlayableLevelId } from "../configs/playableLevels";
import {
  loadLevelConfigFile,
  type LevelConfigData,
} from "../configs/levelConfig";
import { applyDifficulty } from "../configs/difficultyTransform";
import { LASER_DISCHARGE_DURATION } from "../constants/laserCharge";
import { worldBaseActions } from "../ecs/actions/baseActions";
import { enemyActions } from "../ecs/actions/enemyActions";
import { runMoneyActions } from "../ecs/actions/moneyActions";
import { portalActions } from "../ecs/actions/portalActions";
import { questActions } from "../ecs/actions/questActions";
import { runActions } from "../ecs/actions/runActions";
import { statsActions } from "../ecs/actions/statsActions";
import { waveActions } from "../ecs/actions/waveActions";
import { runApplyEffectSystem } from "../ecs/systems/applyEffectSystem";
import { runCorrupterAuraSystem } from "../ecs/systems/corrupterAuraSystem";
import { runDamageSystem } from "../ecs/systems/damageSystem";
import { discardRunEvents } from "../ecs/systems/eventSinkSystem";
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
import { IsEffect, spawnEffectRequest } from "../ecs/traits/effect";
import { moneyChangedRequest } from "../ecs/traits/money";
import { IsRun, RunStatus } from "../ecs/traits/gameRun";
import { isDead } from "../ecs/traits/health";

import { IsStats, RunEnded } from "../ecs/traits/stats";
import {
  getGameplayEntityIds,
  resetGameplayEntityIds,
} from "../ecs/gameplayEntityIds";
import { seedGameplayRandom } from "../ecs/gameplayRandom";
import { getLevel } from "../ecs/selectors/level";
import { projectileActions } from "../ecs/actions/projectileActions";
import { runSimulationPipeline } from "./simulationPipeline";
import { createTowerCombatSystem } from "../ecs/systems/towerCombatSystem";
import type {
  GameSessionController,
  GameSessionDependencies,
  SimulationFrame,
} from "./types";

export const createGameSession = ({
  world,
  loadLevel = loadLevelConfigFile,
  clock,
  getConfig,
  loadDifficulty,
  onStart,
  onEnd,
  onWin,
  resetLevel,
  initializeLevel,
  publishMoneyEvents = false,
  drainEvents,
}: GameSessionDependencies): GameSessionController => {
  let currentSeed: number | undefined;
  let currentLevelId: AnyPlayableLevelId | null = null;
  const loads = createLoadGuard();
  let isRunStarting = false;
  const ids = getGameplayEntityIds(world);
  const towerCombat = createTowerCombatSystem(world, ids.projectile.getNextId);

  const clearRunState = () => {
    discardRunEvents(world);
    for (const receipt of world.query(moneyChangedRequest)) receipt.destroy();
    projectileActions(world).clearProjectiles();
    towerCombat.reset();
    // Clearing portals cascades to their spawns (`SpawnsFrom` autoDestroy).
    runActions(world).endRun();
    portalActions(world).clearPortals();
    waveActions(world).resetWaveState();
    resetLevel(world);
    resetGameplayEntityIds(world);
    worldBaseActions(world).removeBase();

    for (const entity of world.query(IsEffect)) {
      entity.destroy();
    }
    for (const entity of world.query(spawnEffectRequest)) {
      entity.destroy();
    }
  };

  const startRun = async (
    levelId: AnyPlayableLevelId,
    seed?: number
  ): Promise<boolean> => {
    const isCurrent = loads.begin();

    // Flip the run state before the load settles: the camera mounts on
    // gameStatus "playing" against the reset level store. Awaiting the load
    // first would change its framing.
    clearRunState();
    isRunStarting = true;
    onStart?.();
    runActions(world).startRun();

    try {
      let levelData: LevelConfigData = await loadLevel(levelId);
      if (!isCurrent()) return false;

      const { tileSize, enemyTypes, enemyUpgrades } = getConfig();
      if (tileSize <= 0 || !enemyTypes || !enemyUpgrades) {
        throw new Error("Cannot start a run before the game config is loaded.");
      }

      // The single seam between the raw level config and the run.
      const difficulty = await loadDifficulty();
      if (!isCurrent()) return false;
      const {
        levelData: scaledLevelData,
        enemyTypes: scaledEnemyTypes,
        enemyUpgrades: scaledEnemyUpgrades,
        fullRefund,
      } = applyDifficulty(levelData, enemyTypes, enemyUpgrades, difficulty);
      levelData = scaledLevelData;

      isRunStarting = false;
      currentLevelId = levelId;
      currentSeed = seed;
      seedGameplayRandom(world, seed);
      statsActions(world).startRunStats();
      questActions(world).startRunQuests();
      // Stamped before the level data loads so the first frame has a balance.
      runMoneyActions(world).startRunMoney(levelData.startingMoney);
      initializeLevel(world, levelData, tileSize, {
        enemyTypes: scaledEnemyTypes,
        enemyUpgrades: scaledEnemyUpgrades,
        fullRefund,
      });
      armReveal(world);
      worldBaseActions(world).spawnBase(levelData.startingHealth);
      const level = getLevel(world);
      const pathCount = level ? level.pathWaypoints.length : 0;
      for (let i = 0; i < pathCount; i++) {
        portalActions(world).spawnPortal(i);
      }
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      endRun();
      throw error;
    }
  };

  const restartRun = async (): Promise<boolean> => {
    if (!currentLevelId) return false;
    return startRun(currentLevelId, currentSeed);
  };

  const endRun = () => {
    loads.cancel();
    currentLevelId = null;
    isRunStarting = false;
    clearRunState();
    statsActions(world).endRunStats();
    questActions(world).endRunQuests();
    onEnd?.();
  };

  const dispose = () => {
    loads.cancel();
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
    splitEnemies: () => runEnemySplitSystem(world, ids.enemy.getNextId),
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
        { hitThreshold: 0.3, beamDuration: LASER_DISCHARGE_DURATION }
      ),
    updateWaves: (frame: SimulationFrame) =>
      runWaveSystem(world, frame, ids.enemy.getNextId),
    foldMoney: () => runMoneySystem(world, publishMoneyEvents),
    // The record is only written when the win actually resolves (status goes
    // "playing" → "won"), so a build-phase run never advances it.
    resolveWin: () => {
      const before = world.queryFirst(IsRun)?.get(RunStatus) ?? "menu";
      runWinSystem(world);
      const after = world.queryFirst(IsRun)?.get(RunStatus) ?? "menu";
      if (before === "playing" && after === "won" && currentLevelId) {
        onWin?.(currentLevelId);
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
    eventSink: () => drainEvents(world),
  };

  const tick = (frame: SimulationFrame) => {
    if (frame.canResolveGameplay) advanceReveal(world, frame.viewTimeSeconds ?? frame.simulationTimeSeconds);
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
    getTurretYaw: towerCombat.getTurretYaw,
    hasTowerTarget: towerCombat.hasTowerTarget,
  };
};
