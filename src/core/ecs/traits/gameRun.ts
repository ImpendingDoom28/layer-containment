import { trait } from "koota";

import type { EnemyUpgradeId } from "../../types/game";

/**
 * Tags the per-run game entity (spawned at run start, destroyed at run end) —
 * the mirror of the per-run `IsStats` entity.
 */
export const IsRun = trait();

/**
 * The run's enemy-upgrade pick stack (SoA): the upgrades the player picked
 * between waves, in pick order (a pick may repeat up to three times). The
 * wave system and the wave actions read it from the world (the spawn queue
 * is built from it), and the HUD/GUI read it through `useTrait` — the old
 * `useUpgradeStore` mirror is gone. The stack lives on the run entity, so it
 * resets with the run.
 */
// AoS (callback) so the stack is a live array reference: systems read it and
// write it back with `set` (a fresh array per pick), and `useTrait` subscribers
// re-render on the change signal. `UpgradeStack()` is the empty default.
export const UpgradeStack = trait((): EnemyUpgradeId[] => []);
export type UpgradeStackData = EnemyUpgradeId[];

/**
 * Raised by the wave system when the final wave's completion budget elapses;
 * `runWinSystem` (the session pipeline) resolves it the same pass. Mirror of
 * `requestBaseDefeat` → `runBaseDefeatSystem` — the win is no longer a
 * closure callback passed into the wave system.
 */
export const requestWin = trait();
