import { trait } from "koota";

/**
 * Tags the per-run game entity (spawned at run start, destroyed at run end) —
 * the mirror of the per-run `IsStats` entity.
 */
export const IsRun = trait();

/**
 * Raised by the wave system when the final wave's completion budget elapses;
 * `runWinSystem` (the session pipeline) resolves it the same pass. Mirror of
 * `requestBaseDefeat` → `runBaseDefeatSystem` — the win is no longer a
 * closure callback passed into the wave system.
 */
export const requestWin = trait();
