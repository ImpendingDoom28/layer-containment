import type { Entity, World } from "koota";

import { SLOW_MO_BEAT_SECONDS, SLOW_MO_RATE } from "../../../constants/slowMo";
import type { EnemyUpgradeId } from "../../types/game";
import { isRevealSettled } from "../../utils/revealSettle";
import { getGameplayRandom } from "../gameplayRandom";
import { getUpgradeChoiceOptions } from "../actions/upgradeActions";
import { getLevel } from "../selectors/level";
import { GameConfigEnemyUpgrades } from "../traits/gameConfig";
import { WaveCounter } from "../traits/runProgress";
import type { SimulationFrame } from "../../session/types";
import { enemyActions } from "../actions/enemyActions";
import { buildNextWaveQueue } from "../actions/waveActions";
import { spawnLevelEnemy } from "../spawnLevelEnemy";
import { IsRun, requestWin, RunStatus, UpgradeStack } from "../traits/gameRun";
import { IsTower, TowerGrid } from "../traits/tower";
import { upgradeGateRequest, waveClearedPulseReceipt } from "../traits/event";
import {
  IsBuildPhase,
  IsPendingSpawn,
  IsWave,
  IsWaveCleared,
  IsWaveState,
  PendingSpawn,
  PortalNextEnemySize,
  SpawnQueue,
  WaveProgress,
  WaveReadiness,
} from "../traits/wave";
import { runPortalNextEnemySizeSystem } from "./portalNextEnemySizeSystem";

// The slow-mo beat dilates the simulation clock, so the beat adds exactly
// this much simulation time to the completion delay — the gate opens the
// moment the beat ends.
const SLOW_MO_COMPLETION_BUDGET_SECONDS = SLOW_MO_BEAT_SECONDS * SLOW_MO_RATE;

/** Spawned on the first tick; `resetLevelState` tears it down with the level. */
const ensureWaveStateEntity = (world: World): Entity | undefined => {
  const existing = world.queryFirst(IsWaveState);
  if (existing) return existing;
  // Spawn with the AoS traits: a tag-only spawn leaves their stores
  // unallocated, so a later `set` would crash.
  return world.spawn(
    IsWaveState,
    WaveReadiness({ nextWaveReady: true, revealSettled: true }),
    PortalNextEnemySize()
  );
};

export const runWaveSystem = (
  world: World,
  frame: SimulationFrame,
  getNextEnemyId: () => number
): void => {
  if (!frame.canResolveGameplay) return;

  const level = getLevel(world);
  const runEntity = world.queryFirst(IsRun);
  // The `IsRun` entity's `RunStatus` is the simulation's source of truth;
  // the store's `gameStatus` is the view layer's mirror.
  if ((runEntity?.get(RunStatus) ?? "menu") !== "playing") return;
  const currentWave = runEntity?.get(WaveCounter)?.currentWave ?? 0;
  const totalWaves = level?.totalWaves ?? 0;

  const waveEntity = world.queryFirst(IsWave);
  const progress = waveEntity?.get(WaveProgress);
  const inProgress = !!progress && progress.startedAt !== -1;
  // With no IsWave around, pending spawns are the next wave's prebuilt
  // queue and must not hold the clear (counting them hid the "start next
  // wave" button forever).
  const activeQueueLength = waveEntity ? world.query(IsPendingSpawn).length : 0;
  const fieldClear =
    activeQueueLength === 0 &&
    enemyActions(world).getRemainingEnemyCount() === 0;
  const waveCleared = fieldClear && !inProgress;

  // While the completion delay is pending, offering the next wave would
  // skip the upgrade gate / win that runs when the delay elapses.
  const nextWaveReady =
    currentWave === 0 || (currentWave < totalWaves && waveCleared);
  // Wave 1 waits for the comet reveal to settle. `revealedAt` is stamped on
  // the *view* clock, so compare against `viewTimeSeconds`: under e2e
  // fast-forward the simulation clock outruns it and would open wave 1 while
  // the comet is still in flight.
  const revealSettled =
    currentWave === 0
      ? isRevealSettled(world, frame.viewTimeSeconds ?? frame.simulationTimeSeconds)
      : true;
  // Published on the wave-state entity; written only on change so
  // `useTrait` subscribers do not re-render on idle ticks.
  const readyEntity = ensureWaveStateEntity(world);
  const readyState = readyEntity?.get(WaveReadiness);
  if (
    readyEntity &&
    readyState &&
    (readyState.nextWaveReady !== nextWaveReady ||
      readyState.revealSettled !== revealSettled)
  ) {
    readyEntity.set(WaveReadiness, { nextWaveReady, revealSettled });
  }

  const buildPhase = currentWave === 0 || waveCleared;
  if (buildPhase) {
    if (!world.queryFirst(IsBuildPhase)) world.spawn(IsBuildPhase);
  } else {
    for (const entity of world.query(IsBuildPhase)) entity.destroy();
  }

  // Build-phase-only: without the guard, the next wave's preview would
  // clobber the active wave's on its first tick. Called before the wave-0
  // early return so the initial build phase works.
  if (buildPhase) {
    buildNextWaveQueue(world, currentWave + 1);
  }

  if (currentWave === 0 || currentWave > totalWaves) return;
  if (!waveEntity || !progress) return;

  if (fieldClear && inProgress) {
    if (progress.clearedAt === -1) {
      waveEntity.set(WaveProgress, {
        ...progress,
        clearedAt: frame.simulationTimeSeconds,
      });
      waveEntity.add(IsWaveCleared);
      // Event receipt: the pause-clock engine opens its slow-mo segment
      // from this; the clear time keeps the payload on its simulation-time
      // contract.
      world.spawn(
        waveClearedPulseReceipt({ clearedAt: frame.simulationTimeSeconds })
      );
    }
    // The 0.3s completion delay plus the slow-mo beat's simulation-time
    // budget, so the gate lands exactly as the beat ends.
    if (
      progress.clearedAt !== -1 &&
      frame.simulationTimeSeconds - progress.clearedAt >
        0.3 + SLOW_MO_COMPLETION_BUDGET_SECONDS
    ) {
      if (currentWave < totalWaves) {
        const enemyUpgrades =
          world.get(GameConfigEnemyUpgrades) ?? null;
        if (enemyUpgrades && Object.keys(enemyUpgrades).length > 0) {
          // Only offer slow-resistance when a slow tower is placed, so the
          // player is never rewarded for countering a tower they never built.
          let hasSlowTower = false;
          world.query(IsTower, TowerGrid).readEach(([grid]) => {
            if (grid.type === "slow") hasSlowTower = true;
          });
          const allUpgradeIds = (
            Object.keys(enemyUpgrades) as EnemyUpgradeId[]
          ).filter((uid) => uid !== "slowResistance" || hasSlowTower);
          if (allUpgradeIds.length > 0) {
            const choices = getUpgradeChoiceOptions(
              runEntity?.get(UpgradeStack) ?? [],
              allUpgradeIds,
              getGameplayRandom(world)
            );
            world.spawn(
              upgradeGateRequest({ upgradeIds: allUpgradeIds, choices })
            );
          }
        }
      } else {
        // The session pipeline resolves this request in the same pass.
        const run = world.queryFirst(IsRun);
        if (run && !run.has(requestWin)) run.add(requestWin);
      }
      waveEntity.remove(IsWaveCleared);
      waveEntity.destroy();
      return;
    }
    return;
  }

  if (progress.startedAt === -1) {
    waveEntity.set(WaveProgress, {
      ...progress,
      startedAt: frame.simulationTimeSeconds,
    });
    progress.startedAt = frame.simulationTimeSeconds;
  }

  // Drain at most one pending spawn per tick: the lowest `order` at or after
  // the wave's cursor, once its delay is due.
  const timeSinceWaveStart = frame.simulationTimeSeconds - progress.startedAt;
  let bestOrder = -1;
  let bestEntity: Entity | null = null;
  for (const entity of world.query(IsPendingSpawn, SpawnQueue, PendingSpawn)) {
    const queue = entity.get(SpawnQueue)!;
    if (queue.order < progress.nextOrder) continue;
    // Query order is not sorted by `order`, so keep the lowest one found.
    if (bestEntity === null || queue.order < bestOrder) {
      bestOrder = queue.order;
      bestEntity = entity;
    }
  }
  // Due-check comes *after* order selection: with a negative `spawnInterval`
  // a later order could be due first, and per-candidate checking would push
  // the cursor past the earlier spawn so it could never drain.
  if (
    bestEntity !== null &&
    timeSinceWaveStart >= bestEntity.get(SpawnQueue)!.delaySeconds
  ) {
    const data = bestEntity.get(PendingSpawn)!;
    spawnLevelEnemy(
      world,
      getNextEnemyId,
      data.type,
      data.upgrades,
      data.pathIndex,
      data.boss
        ? {
            name: data.boss.name,
            health: data.boss.health,
            speed: data.boss.speed,
            size: data.boss.size,
            healthLoss: data.boss.healthLoss,
            reward: data.boss.reward,
            isBoss: true,
            ...(data.boss.pathSwap
              ? { pathSwap: { swaps: data.boss.pathSwap } }
              : {}),
            ...(data.boss.speedRamp
              ? { speedRamp: data.boss.speedRamp }
              : {}),
            ...(data.boss.model ? { model: data.boss.model } : {}),
            ...(data.boss.hitFlash ? { hitFlash: data.boss.hitFlash } : {}),
          }
        : undefined
    );
    bestEntity.destroy();
    waveEntity.set(WaveProgress, {
      ...waveEntity.get(WaveProgress)!,
      nextOrder: bestOrder + 1,
    });
    // Refresh the per-portal preview for the following queued enemy.
    runPortalNextEnemySizeSystem(world);
  }
};
