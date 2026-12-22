import { trait } from "koota";

// How long (simulation seconds) an enemy stands still before a pending cross.
export const PATH_SWAP_TELEGRAPH_SECONDS = 1;

// How long (simulation seconds) the arrival burst plays after a cross.
export const PATH_SWAP_ARRIVAL_SECONDS = 0.45;

// One path-swap rule: when `pathProgress` first crosses `atProgress`, the
// enemy is re-assigned onto `targetPathIndex`.
export type PathSwapRule = {
  /** Normalized path-progress threshold (0..1) at which the swap fires. */
  atProgress: number;
  /** The enemy keeps its `pathProgress`, so on mirror-symmetric approaches it
   * lands on the mirrored lane of that path. */
  targetPathIndex: number;
};

export type PathSwapData = {
  /** One-shot swap rules, applied in order. Empty = no swaps. */
  swaps: PathSwapRule[];
  /** Index into `swaps` of the next pending rule; `swaps.length` = all done. */
  nextSwap: number;
  /** The simulation timestamp at which the pending swap's jump happens (0 = no
   * telegraph in flight). While it is greater than the current simulation time
   * the enemy stands still; the movement system skips advancing it. */
  telegraphReadyAt: number;
  /** The simulation timestamp at which the most recent cross fired (0 = none
   * yet). The trait is kept `PATH_SWAP_ARRIVAL_SECONDS` after the final cross
   * so the landing visual can play. */
  lastCrossAt: number;
};

const createDefaultPathSwap = (): PathSwapData => ({
  swaps: [],
  nextSwap: 0,
  telegraphReadyAt: 0,
  lastCrossAt: 0,
});

/**
 * A generic, reusable path-swap ability: an enemy carrying this trait is
 * re-assigned onto a different path while keeping its current `pathProgress`.
 * Each swap is telegraphed: the system sets `telegraphReadyAt` and the enemy
 * stays in place until that timestamp, then performs the cross. The system
 * removes the trait once every rule has fired. AoS rather than SoA: `swaps` is
 * an array, and SoA traits only hold primitive fields.
 */
export const PathSwap = trait(createDefaultPathSwap);
