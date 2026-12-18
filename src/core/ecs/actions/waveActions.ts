import { createActions, type Entity, type World } from "koota";

import type { EnemyUpgradeId } from "../../types/game";
import { buildWaveQueue } from "../../../utils/waveEnemyCounts";
import { waveStartedReceipt } from "../traits/event";
import { enemyActions } from "./enemyActions";
import { getLevel } from "../selectors/level";
import { runPortalNextEnemySizeSystem } from "../systems/portalNextEnemySizeSystem";
import { GameConfigEnemyUpgrades } from "../traits/gameConfig";
import { IsRun, UpgradeStack } from "../traits/gameRun";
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

/**
 * (Re)builds the given wave's pending-spawn queue in the build phase. The
 * queue is a set of `IsPendingSpawn` entities (one per item, each
 * `SpawnsFrom` its portal): when one already exists for the same upgrade
 * stack it is current (no-op); otherwise the stale entities are destroyed
 * and the fresh queue is spawned — and the portals' next-enemy preview is
 * re-published from the world. The wave needs no stamp: in the build phase
 * the pending spawns can only be the next wave's (an active wave's queue is
 * drained before the wave can clear), so only the upgrade stack does.
 */
export const buildNextWaveQueue = (world: World, targetWave: number): void => {
  // The level's wave plan (wave configs, count, paths, boss) is the level's
  // static data — read from the `IsLevel` entity, not the level store.
  const level = getLevel(world);
  if (!level) return;
  const { waveConfigs, totalWaves, pathWaypoints, boss } = level;
  if (targetWave <= 0 || targetWave > totalWaves) return;
  // Prebuilding is build-phase-only: while an `IsWave` is in flight the
  // pending queue is that wave's own. Without this, an *empty* wave (whose
  // `startedAt` is never set) reads as cleared from its first tick and its
  // build phase would prebuild the next wave's queue under the active
  // `IsWave` — the drain would then emit those spawns early (zero-delay items
  // on the very first tick), `startWave` would rebuild the consumed queue,
  // and the next wave's enemies would spawn twice. A started wave keeps
  // `inProgress` true until its `IsWave` is destroyed, so the guard never
  // changes the normal (post-completion) prebuild timing.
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
    // The upgrade catalog is the game config, published on the world (the
    // simulation reads it from there instead of the game store).
    world.get(GameConfigEnemyUpgrades) ?? null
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

/**
 * Wave actions: the discrete mutations of the wave system. The per-frame
 * logic (spawning, the completion delay, the readiness / reveal sync) is
 * `runWaveSystem` (`systems/waveSystem.ts`); all state lives on the world —
 * no factory, no closure variables.
 */
export const waveActions = createActions((world) => ({
  /**
   * Starts the next wave (a no-op unless it is actually ready to start).
   * Spawns the `IsWave` entity (the fresh wave's `WaveProgress`) and, when the
   * next wave's queue was not pre-built for the current upgrade stack,
   * rebuilds it — so the portals' "next enemy" preview matches the order the
   * wave actually spawns in.
   */
  startWave: (): void => {
    // `totalWaves` / `pathWaypoints` are the level's static data (the `IsLevel`
    // entity); `currentWave` is the run's progress (the `IsRun` entity's
    // wave counter).
    const level = getLevel(world);
    if (!level) return;
    const { totalWaves, pathWaypoints } = level;
    const runEntity = world.queryFirst(IsRun);
    const currentWave = runEntity?.get(WaveCounter)?.currentWave ?? 0;
    if (currentWave >= totalWaves) return;
    // Hold wave 1 until the comet reveal has settled on the ground. The HUD
    // button is the only start path and it is withheld while `revealSettled`
    // is false (`runWaveSystem` keeps that in sync with the settle timer
    // every frame), but this early return also guards any programmatic start.
    if (currentWave === 0) {
      const levelEntity = world.queryFirst(IsLevel);
      const cometReveal = levelEntity?.get(CometReveal) ?? null;
      const levelRun = levelEntity?.get(LevelRun)?.run ?? 0;
      // A stale reveal from a previous level (a different run id) must not
      // hold this level's wave 1 — it belongs to a level that is no longer
      // loaded.
      const currentReveal =
        cometReveal && cometReveal.run === levelRun ? cometReveal : null;
      const readiness = world.queryFirst(IsWaveState)?.get(WaveReadiness);
      // `armed` (comet in flight) is always blocked; after the impact, only
      // start once the portals have settled (`revealSettled`, maintained by
      // `runWaveSystem`). The explicit `armed` check also closes the single
      // frame before the first tick in which `revealSettled` is still `true`
      // (a missing wave-state entity means no tick ran yet: treat it as
      // settled, the same default the wave system seeds).
      if (
        currentReveal &&
        (currentReveal.phase === "armed" ||
          (readiness ? !readiness.revealSettled : false))
      ) {
        return;
      }
    }
    if (currentWave > 0) {
      // A wave that has started but not yet finished its completion delay must
      // not be replaced: the IsWave entity exists for the whole in-flight
      // window (first spawn until the completion delay elapses), so this is
      // the in-flight guard. The pending-spawn queue is deliberately *not* a
      // guard here — once the wave is done there is no IsWave, and any pending
      // spawns are the next wave's prebuild, which startWave is about to adopt
      // (reusing it when the upgrade stack is unchanged).
      if (world.queryFirst(IsWave)) return;
      if (enemyActions(world).getRemainingEnemyCount() > 0) return;
    }

    const nextWave = currentWave + 1;
    // The run's wave counter and the readiness flags are world state now:
    // the wave system republishes readiness on the next frame; clearing it
    // here closes the start-to-next-tick window (the HUD button hides at
    // once).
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
    // The build phase the towers were placed in is over: clear the
    // `PlacedBetweenWaves` tag from every tower entity (the full-price
    // refund flag), so they (and anything placed mid-wave) sell at the
    // standard fraction from here on.
    for (const entity of world.query(IsBuildPhase)) {
      entity.destroy();
    }
    for (const entity of world.query(IsTower, PlacedBetweenWaves)) {
      entity.remove(PlacedBetweenWaves);
    }

    // The spawn queue was pre-built in the build phase (with the final
    // upgrade stack) so the portals' next-enemy preview matches the order the
    // wave actually spawns in. Reuse it unless the stack changed since (e.g.
    // the last gate reopened), in which case rebuild with the current stack
    // and refresh the preview.
    buildNextWaveQueue(world, nextWave);

    // A fresh IsWave entity per wave: the old closure's reset
    // (spawnQueueIndex = 0, waveStartedAt/waveClearedAt = null,
    // waveStarted = false) is now "spawn a clean entity".
    world.spawn(
      IsWave,
      WaveProgress({ waveNumber: nextWave, startedAt: -1, clearedAt: -1 })
    );
    // The prebuilt queue is this wave's queue now: publish the portals'
    // "next enemy" preview from the world.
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

  /**
   * Enemies still to spawn in the current wave plus those still on the field
   * (the HUD's "N left" readout). 0 at wave 0 and past the last wave. Only
   * the active wave's queue counts (an IsWave in flight); with no wave the
   * pending spawns are the next wave's prebuild and must not show as "left".
   */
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
   * Tears down all wave-owned run state (the IsWave entity, any pending
   * spawns, the build-phase tag) — used on run reset. The pending spawns are
   * normally cascaded away with their portals (`SpawnsFrom` autoDestroy), but
   * a test/edge setup without portals must not leak them either.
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
