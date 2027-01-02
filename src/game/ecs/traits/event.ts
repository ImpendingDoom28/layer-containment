import { trait } from "koota";

import type {
  EnemyType,
  EnemyUpgradeId,
  ProjectileType,
  TowerType,
} from "../../types/game";

/**
 * Event receipts: one-shot world entities the sim raises instead of emitting a
 * `gameEvents` event directly; the `runEventSink` system drains them (converts
 * to a bus event, then destroys). They are the sim's single output channel to
 * the view. Rule: only world-state transitions ride a receipt; view-driven
 * signals that are not world state (money, pause, UI) stay direct emits.
 * All receipts are AoS (fresh payload per entity) and never mutated after spawn.
 */

export type WorldPositionData = { x: number; y: number; z: number };

const createWorldPosition = (): WorldPositionData => ({ x: 0, y: 0, z: 0 });

export type EnemyKilledData = {
  enemyId: number;
  enemyType: EnemyType;
  reward: number;
  size: number;
  color: string;
  worldPosition: WorldPositionData;
};

export const enemyKilledReceipt = trait((): EnemyKilledData => ({
  enemyId: 0,
  enemyType: "basic",
  reward: 0,
  size: 0,
  color: "",
  worldPosition: createWorldPosition(),
}));

export type EnemyReachedEndData = {
  enemyId: number;
  enemyType: EnemyType;
  worldPosition: WorldPositionData;
};

export const enemyReachedEndReceipt = trait((): EnemyReachedEndData => ({
  enemyId: 0,
  enemyType: "basic",
  worldPosition: createWorldPosition(),
}));

export type EnemyDodgedData = {
  enemyId: number;
  enemyType: EnemyType;
  worldPosition: WorldPositionData;
};

export const enemyDodgedReceipt = trait((): EnemyDodgedData => ({
  enemyId: 0,
  enemyType: "basic",
  worldPosition: createWorldPosition(),
}));

// Raised by the projectile-resolution hook; the sink emits it for FX/audio.
export type ProjectileHitData = {
  projectileId: number;
  enemyId: number;
  towerType: TowerType;
  projectileType: ProjectileType;
  aoeRadius?: number;
  color: string;
  worldPosition: WorldPositionData;
};

export const projectileHitReceipt = trait((): ProjectileHitData => ({
  projectileId: 0,
  enemyId: 0,
  towerType: "basic",
  projectileType: "single",
  color: "",
  worldPosition: createWorldPosition(),
}));

export type ProjectileExplosionData = {
  projectileId: number;
  towerType: TowerType;
  worldPosition: WorldPositionData;
};

export const projectileExplosionReceipt = trait(
  (): ProjectileExplosionData => ({
    projectileId: 0,
    towerType: "basic",
    worldPosition: createWorldPosition(),
  })
);

export type TowerFireData = {
  towerId: number;
  towerType: TowerType;
  laserFiredAt?: number;
  worldPosition: WorldPositionData;
  muzzleLocal: WorldPositionData | null;
};

export const towerFireReceipt = trait((): TowerFireData => ({
  towerId: 0,
  towerType: "basic",
  worldPosition: createWorldPosition(),
  muzzleLocal: null,
}));

export type TowerPlacedData = {
  towerId: number;
  towerType: TowerType;
  gridX: number;
  gridZ: number;
  worldPosition: WorldPositionData;
};

export const towerPlacedReceipt = trait((): TowerPlacedData => ({
  towerId: 0,
  towerType: "basic",
  gridX: 0,
  gridZ: 0,
  worldPosition: createWorldPosition(),
}));

export type TowerSoldData = {
  towerId: number;
  towerType: TowerType;
  sellPrice: number;
  worldPosition: WorldPositionData;
};

export const towerSoldReceipt = trait((): TowerSoldData => ({
  towerId: 0,
  towerType: "basic",
  sellPrice: 0,
  worldPosition: createWorldPosition(),
}));

export type WaveStartedData = {
  waveNumber: number;
  worldPosition: WorldPositionData;
};

export const waveStartedReceipt = trait((): WaveStartedData => ({
  waveNumber: 0,
  worldPosition: createWorldPosition(),
}));

export type BaseDamageData = {
  amount: number;
  worldPosition?: WorldPositionData;
};

export const baseDamageReceipt = trait((): BaseDamageData => ({
  amount: 0,
}));

export type GameWonData = { gameWonType: "win" };

export const gameWonReceipt = trait((): GameWonData => ({
  gameWonType: "win",
}));

export type GameOverData = { gameOverType: "loss" };

export const gameOverReceipt = trait((): GameOverData => ({
  gameOverType: "loss",
}));

/**
 * The last-enemy slow-mo beat: raised by the wave system at the moment of the
 * clear; the pause-clock engine listens for it on the event bus.
 */
export type WaveClearedPulseData = { clearedAt: number };

export const waveClearedPulseReceipt = trait((): WaveClearedPulseData => ({
  clearedAt: 0,
}));

/**
 * The upgrade gate was raised: the completion branch lists the catalog it may
 * offer (Unstoppable pre-filtered — it only counters a placed slow tower); the
 * view draws the three choices and the pick lands via `upgradeActions`.
 */
export type UpgradeGateRequestData = {
  upgradeIds: EnemyUpgradeId[];
  choices: EnemyUpgradeId[];
};

export const upgradeGateRequest = trait((): UpgradeGateRequestData => ({
  upgradeIds: [],
  choices: [],
}));

/**
 * A sim-rejected player action (unaffordable/blocked placement). View-driven
 * denials that are not world state stay direct emits — see the header comment.
 */
export type UiActionDeniedReceiptData = {
  reason: "insufficient_funds" | "blocked_tile";
  towerType: TowerType;
  elementId: string;
  worldPosition: { x: number; z: number } | null;
};

export const uiActionDeniedReceipt = trait((): UiActionDeniedReceiptData => ({
  reason: "insufficient_funds",
  towerType: "basic",
  elementId: "",
  worldPosition: null,
}));

/**
 * The almanac is a persisted view-layer record, so the simulation raises this
 * receipt instead of writing it; the sink drains it into
 * `useSaveStore.discoverEnemy`.
 */
export type EnemyDiscoveredData = { enemyType: EnemyType };

export const enemyDiscoveredReceipt = trait((): EnemyDiscoveredData => ({
  enemyType: "basic",
}));
