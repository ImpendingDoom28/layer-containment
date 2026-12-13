import type { Entity, World } from "koota";

import { SLOW_MO_BEAT_SECONDS, SLOW_MO_RATE } from "../../../constants/slowMo";
import type { EnemyUpgradeId } from "../../types/game";
import { isRevealSettled } from "../../utils/revealSettle";
import { useGameStore } from "../../stores/useGameStore";
import { useLevelStore } from "../../stores/useLevelStore";
import { useUpgradeStore } from "../../stores/useUpgradeStore";
import { getLevel } from "../selectors/level";
import { useWaveStore } from "../../stores/useWaveStore";
import type { SimulationFrame } from "../../session/types";
import { enemyActions } from "../actions/enemyActions";
import { buildNextWaveQueue } from "../actions/waveActions";
import { spawnLevelEnemy } from "../spawnLevelEnemy";
import { IsRun, requestWin } from "../traits/gameRun";
import { IsTower, TowerGrid } from "../traits/tower";
import {
  IsBuildPhase,
  IsPendingSpawn,
  IsWave,
  IsWaveCleared,
  PendingSpawn,
  SpawnQueue,
  WaveProgress,
} from "../traits/wave";
import { runPortalNextEnemySizeSystem } from "./portalNextEnemySizeSystem";

// The last-enemy slow-mo beat (wall time, `SLOW_MO_BEAT_SECONDS` at
// `SLOW_MO_RATE` of real time, see `constants/slowMo.ts`) is driven by the
// simulation clock's own dilation. During the beat, simulation time advances
// at `SLOW_MO_RATE`, so the beat adds exactly this much simulation time to
// the completion delay — the upgrade gate opens the moment the beat ends.
const SLOW_MO_COMPLETION_BUDGET_SECONDS = SLOW_MO_BEAT_SECONDS * SLOW_MO_RATE;

/**
 * The wave system, stateless: all of its state lives on world entities — the
 * active `IsWave` (its `WaveProgress`), the pending spawn entities (the active
 * / prebuilt queue), the `IsRun` (win requests), plus the wave store for the
 * derived view state (`nextWaveReady`, `revealSettled`, the slow-mo pulse,
 * the portal previews).
 */
export const runWaveSystem = (
  world: World,
  frame: SimulationFrame,
  getNextEnemyId: () => number
): void => {
  if (!frame.canResolveGameplay) return;
  if (useGameStore.getState().gameStatus !== "playing") return;

  // `totalWaves` is the level's static data (the `IsLevel` entity); `currentWave`
  // is the run's progress (the level store, until the GameRun entity in #5).
  const level = getLevel(world);
  const { currentWave } = useLevelStore.getState();
  const totalWaves = level?.totalWaves ?? 0;

  const waveEntity = world.queryFirst(IsWave);
  const progress = waveEntity?.get(WaveProgress);
  // In progress = a wave has emitted at least one spawn but its completion
  // delay hasn't elapsed yet.
  const inProgress = !!progress && progress.startedAt !== -1;
  // The field is clear once the *active* wave's queue is drained and no
  // enemies remain (alive, pending death, or pending split). Pending spawns
  // only count while a wave is in flight: with no IsWave around they are the
  // next wave's prebuilt queue, which must not hold the clear — the old
  // closure kept the prebuild in a separate variable for exactly this
  // reason, and counting it here hid the "start next wave" button forever.
  const activeQueueLength = waveEntity ? world.query(IsPendingSpawn).length : 0;
  const fieldClear =
    activeQueueLength === 0 &&
    enemyActions(world).getRemainingEnemyCount() === 0;
  const waveCleared = fieldClear && !inProgress;

  // A cleared wave is only "ready" for the next one once its completion
  // delay has run. While the delay is pending, the player must not be
  // offered the next wave — starting it would skip the upgrade gate / win
  // that runs when the delay elapses.
  const nextWaveReady =
    currentWave === 0 || (currentWave < totalWaves && waveCleared);
  if (useWaveStore.getState().nextWaveReady !== nextWaveReady) {
    useWaveStore.getState().setNextWaveReady(nextWaveReady);
  }
  // Wave 1 must not start until the comet reveal has settled on the ground
  // (the portals have finished rising out of the scorch). Tracked in the
  // wave store (not folded into `nextWaveReady`) so the "waiting for the
  // next wave" pause-blocking is unchanged while the comet is in flight.
  //
  // `revealedAt` is stamped on the scene's *view* clock (the FX runs at wall
  // time), so the gate compares against `viewTimeSeconds` — under the e2e
  // fast-forward the simulation clock outruns the view clock, and settling
  // on it would open wave 1 while the comet is still in flight. In
  // production the two clocks coincide, so the fallback keeps this exact.
  const revealSettled =
    currentWave === 0
      ? isRevealSettled(frame.viewTimeSeconds ?? frame.simulationTimeSeconds)
      : true;
  if (useWaveStore.getState().revealSettled !== revealSettled) {
    useWaveStore.getState().setRevealSettled(revealSettled);
  }

  // Keep the build-phase tag in sync: on at wave 0 (the initial build phase)
  // or once a wave has fully cleared — off while a wave is in flight.
  const buildPhase = currentWave === 0 || waveCleared;
  if (buildPhase) {
    if (!world.queryFirst(IsBuildPhase)) world.spawn(IsBuildPhase);
  } else {
    for (const entity of world.query(IsBuildPhase)) entity.destroy();
  }

  // During the build phase, build the next wave's queue so the portals can
  // preview the specific enemy about to emerge from each — and re-build it if
  // the upgrade stack changes (the player re-picks in a reopened gate). While
  // a wave is active the portals' preview must keep pointing at that wave's
  // own queue (published as it drains), so the build is build-phase-only:
  // without the guard, the next wave's preview would clobber the active
  // wave's on its first tick. Called before the wave-0 early return so the
  // initial build phase works.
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
      useWaveStore.getState().bumpWaveClearedPulse();
    }
    // The 0.3s completion delay plus the slow-mo beat's simulation-time
    // budget, measured from the clear: the beat eases the world to
    // `SLOW_MO_RATE` for `SLOW_MO_BEAT_SECONDS`, during which simulation
    // time itself runs that slow, so the gate lands exactly as the beat ends.
    if (
      progress.clearedAt !== -1 &&
      frame.simulationTimeSeconds - progress.clearedAt >
        0.3 + SLOW_MO_COMPLETION_BUDGET_SECONDS
    ) {
      if (currentWave < totalWaves) {
        const enemyUpgrades = useGameStore.getState().enemyUpgrades;
        if (enemyUpgrades && Object.keys(enemyUpgrades).length > 0) {
          // The Unstoppable (slow-resistance) upgrade only counters a slow
          // tower: offer it in the choice only when the player has placed at
          // least one, so a player is never rewarded for countering a tower
          // they never built.
          let hasSlowTower = false;
          world.query(IsTower, TowerGrid).readEach(([grid]) => {
            if (grid.type === "slow") hasSlowTower = true;
          });
          const allUpgradeIds = (
            Object.keys(enemyUpgrades) as EnemyUpgradeId[]
          ).filter((uid) => uid !== "slowResistance" || hasSlowTower);
          if (allUpgradeIds.length > 0) {
            useUpgradeStore.getState().openEnemyUpgradeGate(allUpgradeIds);
          }
        }
      } else {
        // The win is an ECS request: the wave system just marks the run and
        // the session pipeline resolves it in the same pass (the `requestWin`
        // / `runWinSystem` mirror of `requestBaseDefeat` /
        // `runBaseDefeatSystem`) — no longer a closure callback.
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
  // the wave's cursor, once its delay is due (the queue drains in order, one
  // per tick — the boss at order 0 goes first on the wave's first tick).
  const timeSinceWaveStart = frame.simulationTimeSeconds - progress.startedAt;
  let bestOrder = -1;
  let bestEntity: Entity | null = null;
  for (const entity of world.query(IsPendingSpawn, SpawnQueue, PendingSpawn)) {
    const queue = entity.get(SpawnQueue)!;
    if (queue.order < progress.nextOrder) continue;
    // Query order is not sorted by `order`, so keep the lowest one found —
    // the queue drains in order (one per tick), never skipping ahead.
    if (bestEntity === null || queue.order < bestOrder) {
      bestOrder = queue.order;
      bestEntity = entity;
    }
  }
  // The due-check comes *after* the order selection: the delay sequence is
  // non-monotonic only when a group has a negative `spawnInterval` (which
  // passes the level schema), and in that case a later order could be due
  // before an earlier one — checking per-candidate would let the later one
  // drain first, pushing the cursor past the earlier spawn, which could then
  // never drain and the wave could not clear.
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
            ...(data.boss.speedBurst
              ? { speedBurst: data.boss.speedBurst }
              : {}),
          }
        : undefined
    );
    bestEntity.destroy();
    waveEntity.set(WaveProgress, {
      ...waveEntity.get(WaveProgress)!,
      nextOrder: bestOrder + 1,
    });
    // The portal's "next enemy" is now the following queued enemy: refresh
    // the per-portal preview so the next portal adjusts to it right before
    // it emerges.
    runPortalNextEnemySizeSystem(world);
  }
};
