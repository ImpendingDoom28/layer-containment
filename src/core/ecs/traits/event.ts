import { trait } from "koota";

import type {
  EnemyType,
  EnemyUpgradeId,
  ProjectileType,
  TowerType,
} from "../../types/game";

/**
 * Event receipts: one-shot world entities the simulation raises in place of
 * emitting a `gameEvents` event directly, and that the `runEventSink` system
 * drains (converts to the corresponding bus event, then destroys). They are
 * the simulation's single output channel to the view — the "world-as-truth +
 * one event sink" of the decoupling plan: the sim writes the world and raises
 * a receipt, and exactly one place (the sink, at the end of every frame)
 * projects it onto the event bus that the audio and FX consumers subscribe to.
 *
 * Every receipt is a world-state transition the sim owns: a kill, a leak, a
 * dodge, a base hit, a wave start, a tower place/sell, a win, a loss, a
 * rejected placement. View-driven signals that are not world state (money,
 * level enter, pause, button/touch UI, the comet impact) stay direct emits —
 * including the UI denials the view raises itself; only the placement action's
 * rejections (world state) ride a receipt.
 *
 * All receipts are AoS (a fresh payload object per entity): several carry a
 * nested `worldPosition` (or an optional one) and SoA traits hold primitives
 * only. A receipt is never mutated after spawn — it is raised, drained, and
 * destroyed — so change tracking is unnecessary.
 */

export type WorldPositionData = { x: number; y: number; z: number };

const createWorldPosition = (): WorldPositionData => ({ x: 0, y: 0, z: 0 });

/** A combat enemy was killed (the death was settled by the EnemyDeathSystem). */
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

/** A combat enemy reached the end of its path (the base took its healthLoss). */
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

/** A hit was dodged by a missing-out enemy (no damage dealt). */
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

/**
 * A projectile connected with an enemy (a hit landed). Raised by the
 * projectile-resolution hook; the sink emits it for the impact FX and audio.
 */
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

/** An AoE / BRL rocket detonated (its area damage resolved). */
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

/** A tower fired (the projectile left the muzzle). */
export type TowerFireData = {
  towerId: number;
  towerType: TowerType;
  worldPosition: WorldPositionData;
  muzzleLocal: WorldPositionData | null;
};

export const towerFireReceipt = trait((): TowerFireData => ({
  towerId: 0,
  towerType: "basic",
  worldPosition: createWorldPosition(),
  muzzleLocal: null,
}));

/** The player placed a tower on a tile. */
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

/** The player sold a tower (the refund was paid). */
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

/** A new wave started. */
export type WaveStartedData = {
  waveNumber: number;
  worldPosition: WorldPositionData;
};

export const waveStartedReceipt = trait((): WaveStartedData => ({
  waveNumber: 0,
  worldPosition: createWorldPosition(),
}));

/** The player's base took damage (an enemy reached the end of a path). */
export type BaseDamageData = {
  amount: number;
  worldPosition?: WorldPositionData;
};

export const baseDamageReceipt = trait((): BaseDamageData => ({
  amount: 0,
}));

/** The run was won. */
export type GameWonData = { gameWonType: "win" };

export const gameWonReceipt = trait((): GameWonData => ({
  gameWonType: "win",
}));

/** The run was lost (the base was destroyed). */
export type GameOverData = { gameOverType: "loss" };

export const gameOverReceipt = trait((): GameOverData => ({
  gameOverType: "loss",
}));

/**
 * The field just cleared (the last enemy of the active wave is gone): the
 * last-enemy slow-mo beat. Raised by the wave system at the moment of the
 * clear; the pause-clock engine listens for it on the event bus (it opens its
 * slow-mo segment on the beat) and the event sink drains the receipt. The
 * old wave store's `waveClearedPulse` counter is gone with it.
 */
export type WaveClearedPulseData = { clearedAt: number };

export const waveClearedPulseReceipt = trait((): WaveClearedPulseData => ({
  clearedAt: 0,
}));

/**
 * The upgrade gate was raised: the wave system's completion branch lists the
 * catalog it may offer (the Unstoppable option pre-filtered — it only
 * counters a placed slow tower). The view draws the three random choices from
 * the catalog and the run's current `UpgradeStack`, shows the gate, and the
 * pick lands back on the stack through `upgradeActions.pickUpgrade`. The
 * receipt is drained by the event sink (it emits `UPGRADE_GATE_OPENED` for the
 * audio/FX consumers) — the old `useUpgradeStore` gate state is gone with it.
 */
export type UpgradeGateRequestData = { upgradeIds: EnemyUpgradeId[] };

export const upgradeGateRequest = trait((): UpgradeGateRequestData => ({
  upgradeIds: [],
}));

/**
 * A player action the simulation rejected (an unaffordable or blocked tower
 * placement): the placement action raises this receipt instead of emitting
 * `UI_ACTION_DENIED` directly, and the event sink drains it (the audio, HUD
 * shake, and ripple consumers keep listening on the bus). View-driven denials
 * that are not world state (button presses, hold-button feedback) stay direct
 * emits — see the header comment.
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
 * An enemy type entered the field during a live run: the spawn action raises
 * this receipt (the almanac is a persisted view-layer record — a localStorage
 * zustand store — so the simulation must not write it directly), and the event
 * sink drains it and calls `useAlmanacStore.discoverEnemy`. The gate itself
 * (a run in progress) stays in the spawn action: it reads the `IsRun` entity's
 * `RunStatus`, which is world state.
 */
export type EnemyDiscoveredData = { enemyType: EnemyType };

export const enemyDiscoveredReceipt = trait((): EnemyDiscoveredData => ({
  enemyType: "basic",
}));
