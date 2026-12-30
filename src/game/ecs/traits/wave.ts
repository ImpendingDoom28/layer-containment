import { relation, trait, type TraitRecord } from "koota";

import type { EnemyType, EnemyUpgradeId } from "../../types/game";
import type { BossSpawnStats } from "../../mechanics/waveEnemyCounts";

// The active wave entity (at most one: `startWave` blocks while one is in flight).
export const IsWave = trait();

/**
 * `-1` sentinels: `startedAt` = sim time the first spawn was emitted (all
 * delays measured from it); `clearedAt` = first field-clearing observation
 * (the slow-mo pulse fires when stamped). `nextOrder` is the drain cursor.
 */
export const WaveProgress = trait({
  waveNumber: 0,
  startedAt: -1,
  clearedAt: -1,
  nextOrder: 0,
});
export type WaveProgressData = TraitRecord<typeof WaveProgress>;

// The banner's across-remount memory of announcing this wave; dies with the entity.
export const BossWaveAnnounced = trait();

/**
 * The field cleared: the completion delay is running — the next wave must not
 * be offered or started until it elapses.
 */
export const IsWaveCleared = trait();

// Build phase: the spawn queue is (re)built while this is on so the portals
// preview the exact order that will spawn.
export const IsBuildPhase = trait();

// The world's single wave-state entity: derived view state outliving `IsWave`.
export const IsWaveState = trait();

/**
 * Written only on change so subscribers do not re-render on idle ticks.
 */
export const WaveReadiness = trait({ nextWaveReady: true, revealSettled: true });
export type WaveReadinessData = TraitRecord<typeof WaveReadiness>;

// Per-portal "next enemy" sizes the portals ease toward (keyed by path index,
// `null` = no preview).
export type PortalNextEnemySizes = Record<number, number | null>;

export const PortalNextEnemySize = trait(
  (): PortalNextEnemySizes => ({})
);

export const IsPortal = trait();

export const PortalPath = trait({ index: 0 });

// A queued (not yet emitted) spawn; destroyed when emitted or on rebuild.
export const IsPendingSpawn = trait();

// `order` = global queue position (0 = first to emit); `delaySeconds` measured
// from the wave's first spawn.
export const SpawnQueue = trait({ order: 0, delaySeconds: 0 });
export type SpawnQueueData = TraitRecord<typeof SpawnQueue>;

// AoS callback — each entity gets a fresh copy; the store's upgrade stack is readonly.
export type PendingSpawnData = {
  type: EnemyType;
  upgrades: EnemyUpgradeId[];
  pathIndex: number;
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

// Source = pending-spawn entity, target = portal entity. `autoDestroy:
// "orphan"` keeps queued spawns from leaking on portal teardown.
export const SpawnsFrom = relation({ autoDestroy: "orphan" });
