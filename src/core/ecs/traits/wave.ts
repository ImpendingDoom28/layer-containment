import { relation, trait, type TraitRecord } from "koota";

import type { EnemyType, EnemyUpgradeId } from "../../types/game";
import type { BossSpawnStats } from "../../../utils/waveEnemyCounts";

/**
 * Tags the active wave entity (at most one at a time: `startWave` blocks
 * while one is in flight). Spawns when a wave starts, is destroyed the moment
 * its completion delay elapses (gate or win fired) and on run teardown — the
 * old wave system's closure state (`spawnQueueIndex`, `waveStartedAt`,
 * `waveClearedAt`, `waveStarted`) now lives on this entity.
 */
export const IsWave = trait();

/**
 * SoA. `-1` sentinels: `startedAt` = the simulation time the first spawn was
 * emitted (the wave-start clock all spawn delays are measured from),
 * `clearedAt` = the first observation of the field clearing (the slow-mo
 * pulse fires when it is stamped). `nextOrder` is the drain cursor: the next
 * pending spawn to emit is the lowest `order` still >= `nextOrder`.
 */
export const WaveProgress = trait({
  waveNumber: 0,
  startedAt: -1,
  clearedAt: -1,
  nextOrder: 0,
});
export type WaveProgressData = TraitRecord<typeof WaveProgress>;

/**
 * Tagged by the boss-wave banner the moment it has announced this wave. The
 * banner can unmount and remount during a wave (the game menu closes and
 * reopens its subtree), and its in-component memory resets on remount — the
 * flag on the wave entity is the across-remount memory, and it dies with the
 * entity when the wave ends.
 */
export const BossWaveAnnounced = trait();

/**
 * Tagged the moment the field clears (queue drained, no living enemies).
 * While it is on, the completion delay is running — the next wave must not be
 * offered or started. Removed when the delay elapses (gate or win fired).
 */
export const IsWaveCleared = trait();

/**
 * Tagged during the build phase — the wave has fully cleared (or no wave has
 * started yet at wave 0) and the next hasn't started. The next wave's spawn
 * queue is (re)built while this is on so the portals preview the exact order
 * that will spawn.
 */
export const IsBuildPhase = trait();

/**
 * Tags the world's single wave-state entity: the wave system's derived view
 * state that outlives the active `IsWave` (the readiness flags). Spawned on
 * the wave system's first tick, torn down with the level on reset.
 */
export const IsWaveState = trait();

/**
 * SoA: the wave system's derived view state — whether the next wave may be
 * started (`nextWaveReady`) and whether the level's comet reveal has settled
 * on the ground (`revealSettled`, the wave-1 gate). The HUD's start-wave
 * button, the pause gate, and the in-canvas preview read it through
 * `useTrait` instead of the old wave store. Written only on change so
 * subscribers do not re-render on idle ticks.
 */
export const WaveReadiness = trait({ nextWaveReady: true, revealSettled: true });
export type WaveReadinessData = TraitRecord<typeof WaveReadiness>;

/**
 * AoS: the per-portal "next enemy" sizes the portals ease toward — keyed by
 * the portal's path index, values the enemy size (or `null` for no preview).
 * Published by the portal-preview system (it reads the pending queue and the
 * enemy config from the world) and consumed by the `Portal` render component
 * through `useTrait` — the old wave store's `portalNextEnemySize` mirror is
 * gone with it. A fresh empty record per world (AoS callback trait).
 */
export type PortalNextEnemySizes = Record<number, number | null>;

export const PortalNextEnemySize = trait(
  (): PortalNextEnemySizes => ({})
);

/** Tags a spawn-portal entity — one per level path, per run. */
export const IsPortal = trait();

/** SoA: the portal's index into `pathWaypoints` (0-based). */
export const PortalPath = trait({ index: 0 });

/**
 * Tags a queued (not yet emitted) spawn — one entity per queue item, so the
 * queue is queryable and the prebuilt-queue logic is plain world data.
 * Destroyed when the spawn is emitted (or on rebuild / run teardown).
 */
export const IsPendingSpawn = trait();

/**
 * SoA. `order` is the global queue position (0 = first to emit; the boss
 * takes 0), `delaySeconds` the delay from the wave's first spawn.
 */
export const SpawnQueue = trait({ order: 0, delaySeconds: 0 });
export type SpawnQueueData = TraitRecord<typeof SpawnQueue>;

/**
 * Per-spawn payload. AoS (callback) so each entity gets a fresh copy of the
 * arrays / boss object: the wave's upgrade stack (a copy — the store hands it
 * out as `readonly`) and the boss's base stats (absent for regular spawns).
 */
export type PendingSpawnData = {
  type: EnemyType;
  upgrades: EnemyUpgradeId[];
  /** Resolved portal (path index); single-portal levels store 0. */
  pathIndex: number;
  /** `stack.join("|")` of the stack this queue was built with (invalidation stamp). */
  stackKey: string;
  boss?: BossSpawnStats;
};

const createPendingSpawnData = (): PendingSpawnData => ({
  type: "basic",
  upgrades: [],
  pathIndex: 0,
  stackKey: "",
});

export const PendingSpawn = trait(createPendingSpawnData);

/**
 * Source = pending-spawn entity, target = portal entity. Makes "what will
 * portal X emit next" a query (`SpawnsFrom(portal)`) and lets the per-portal
 * size preview be driven off the world. `autoDestroy: "orphan"`: destroying
 * the portal destroys its queued spawns (run teardown), so they never leak.
 */
export const SpawnsFrom = relation({ autoDestroy: "orphan" });
