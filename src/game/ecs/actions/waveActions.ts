import { createActions, type Entity, type World } from "koota";

import type { EnemyUpgradeId } from "../../types/game";
import { getGameplayRandom } from "../gameplayRandom";
import { buildWaveQueue } from "../../mechanics/waveEnemyCounts";
import { waveStartedReceipt } from "../traits/event";
import { enemyActions } from "./enemyActions";
import { getLevel } from "../selectors/level";
import { runPortalNextEnemySizeSystem } from "../systems/portalNextEnemySizeSystem";
import { GameConfigEnemyUpgrades } from "../traits/gameConfig";
import { IsRun, PendingUpgrade, UpgradeStack } from "../traits/gameRun";
import { CometReveal, IsLevel, LevelRun } from "../traits/level";
import { WaveCounter } from "../traits/runProgress";
import { IsTower, PlacedBetweenWaves } from "../traits/tower";
import {
  IsBuildPhase,
  IsPendingSpawn,
  IsPortal,
  IsWave,
  IsWaveCleared,
  IsWaveState,
  PendingSpawn,
  PortalPath,
  SpawnQueue,
  SpawnsFrom,
  WaveProgress,
  WaveReadiness,
} from "../traits/wave";

const stackKey = (stack: readonly EnemyUpgradeId[]) => stack.join("|");

// (Re)builds the given wave's pending-spawn queue; no-op when one already
// exists for the same upgrade stack.
export const buildNextWaveQueue = (world: World, targetWave: number): void => {
  // The level's wave plan is read from the `IsLevel` entity.
  const level = getLevel(world);
  if (!level) return;
  const { waveConfigs, totalWaves, pathWaypoints, boss } = level;
  if (targetWave <= 0 || targetWave > totalWaves) return;
  // Without this, an *empty* wave (whose `startedAt` is never set) reads as
  // cleared from its first tick and the next wave's enemies would spawn twice.
  if (world.queryFirst(IsWave)) return;

  const stack = world.queryFirst(IsRun)?.get(UpgradeStack) ?? [];
  const key = stackKey(stack);
  const existing = world.queryFirst(IsPendingSpawn, PendingSpawn);
  if (existing) {
    const data = existing.get(PendingSpawn)!;
    if (data.stackKey === key) return; // already built with this stack
    for (const entity of world.query(IsPendingSpawn)) {
      entity.destroy();
    }
  }

  const queue = buildWaveQueue(
    targetWave,
    stack,
    waveConfigs,
    totalWaves,
    pathWaypoints.length,
    boss,
    // The upgrade catalog is published on the world.
    world.get(GameConfigEnemyUpgrades) ?? null,
    getGameplayRandom(world)
  );
  if (!queue) return;

  const portals = world.query(IsPortal, PortalPath);
  queue.forEach((item, order) => {
    let portal: Entity | null = null;
    for (const candidate of portals) {
      if (candidate.get(PortalPath)!.index === (item.pathIndex ?? 0)) {
        portal = candidate;
        break;
      }
    }
    const entity = world.spawn(
      IsPendingSpawn,
      SpawnQueue({ order, delaySeconds: item.delaySeconds }),
      PendingSpawn({
        type: item.type,
        upgrades: [...item.upgrades],
        pathIndex: item.pathIndex ?? 0,
        stackKey: key,
        ...(item.boss ? { boss: item.boss } : {}),
      })
    );
    if (portal) entity.add(SpawnsFrom(portal));
  });
  runPortalNextEnemySizeSystem(world);
};

// Wave actions: the discrete mutations of the wave system.
export const waveActions = createActions((world) => ({
  /** Starts the next wave (a no-op unless it is actually ready to start). */
  startWave: (): void => {
    // `totalWaves` / `pathWaypoints` are the level's static data.
    const level = getLevel(world);
    if (!level) return;
    const { totalWaves, pathWaypoints } = level;
    const runEntity = world.queryFirst(IsRun);
    if (runEntity?.has(PendingUpgrade)) return;
    const currentWave = runEntity?.get(WaveCounter)?.currentWave ?? 0;
    if (currentWave >= totalWaves) return;
    // Hold wave 1 until the comet reveal has settled on the ground.
    if (currentWave === 0) {
      const levelEntity = world.queryFirst(IsLevel);
      const cometReveal = levelEntity?.get(CometReveal) ?? null;
      const levelRun = levelEntity?.get(LevelRun)?.run ?? 0;
      // A stale reveal from a previous level must not hold this level's wave 1.
      const currentReveal =
        cometReveal && cometReveal.run === levelRun ? cometReveal : null;
      const readiness = world.queryFirst(IsWaveState)?.get(WaveReadiness);
      // `armed` (comet in flight) is always blocked; after the impact, only
      // start once the portals have settled.
      if (
        currentReveal &&
        (currentReveal.phase === "armed" ||
          (readiness ? !readiness.revealSettled : false))
      ) {
        return;
      }
    }
    if (currentWave > 0) {
      // In-flight guard: the pending-spawn queue is deliberately *not* a guard
      // here — any pending spawns are the next wave's prebuild.
      if (world.queryFirst(IsWave)) return;
      if (enemyActions(world).getRemainingEnemyCount() > 0) return;
    }

    const nextWave = currentWave + 1;
    // Clearing readiness here closes the start-to-next-tick window.
    const readinessEntity = world.queryFirst(IsWaveState);
    if (readinessEntity) {
      readinessEntity.set(WaveReadiness, {
        nextWaveReady: false,
        revealSettled: readinessEntity.get(WaveReadiness)!.revealSettled,
      });
    }
    if (runEntity) {
      runEntity.set(WaveCounter, { currentWave: nextWave });
    }
    // Clear the `PlacedBetweenWaves` tag so towers sell at the standard fraction.
    for (const entity of world.query(IsBuildPhase)) {
      entity.destroy();
    }
    for (const entity of world.query(IsTower, PlacedBetweenWaves)) {
      entity.remove(PlacedBetweenWaves);
    }

    // Reuse the pre-built queue unless the upgrade stack changed since.
    buildNextWaveQueue(world, nextWave);

    // A fresh IsWave entity per wave.
    world.spawn(
      IsWave,
      WaveProgress({ waveNumber: nextWave, startedAt: -1, clearedAt: -1 })
    );
    // Publish the portals' "next enemy" preview.
    runPortalNextEnemySizeSystem(world);

    const waypoint = pathWaypoints[0]?.[0];
    world.spawn(
      waveStartedReceipt({
        waveNumber: nextWave,
        worldPosition: waypoint
          ? { x: waypoint.x, y: waypoint.y, z: waypoint.z }
          : { x: 0, y: 0, z: 0 },
      })
    );
  },

  /** Enemies still to spawn in the current wave plus those still on the field. */
  getRemainingEnemiesInWave: (): number => {
    const level = getLevel(world);
    if (!level) return 0;
    const { totalWaves } = level;
    const currentWave =
      world.queryFirst(IsRun)?.get(WaveCounter)?.currentWave ?? 0;
    if (currentWave === 0 || currentWave > totalWaves) return 0;
    const activeQueueLength = world.queryFirst(IsWave)
      ? world.query(IsPendingSpawn).length
      : 0;
    return activeQueueLength + enemyActions(world).getRemainingEnemyCount();
  },

  /**
   * Tears down all wave-owned run state. A test/edge setup without portals
   * must not leak the pending spawns.
   */
  resetWaveState: (): void => {
    for (const entity of world.query(IsWave)) {
      entity.remove(IsWaveCleared);
      entity.destroy();
    }
    for (const entity of world.query(IsPendingSpawn)) {
      entity.destroy();
    }
    for (const entity of world.query(IsBuildPhase)) {
      entity.destroy();
    }
  },
}));
