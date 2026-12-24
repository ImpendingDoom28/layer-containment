import { trait } from "koota";

import type { EnemyUpgradeId, GameStatus } from "../../types/game";

// Tags the per-run game entity (spawned at run start, destroyed at run end).
export const IsRun = trait();

/**
 * The run's live status (AoS): the simulation's source of truth for "may the
 * systems resolve gameplay". The DOM view layer keeps its own `gameStatus`;
 * the simulation never reads it.
 */
export const RunStatus = trait((): GameStatus => "menu");
export type RunStatusData = GameStatus;

// AoS (callback) so the stack is a live array reference: systems read it and
// write it back with `set` (a fresh array per pick).
export const UpgradeStack = trait((): EnemyUpgradeId[] => []);
export type UpgradeStackData = EnemyUpgradeId[];

// Raised by the wave system when the final wave's completion budget elapses.
export const requestWin = trait();
