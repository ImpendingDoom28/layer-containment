/**
 * Per-portal body size of the *next* enemy that portal will spawn (or null
 * when it emits no more). Published to the wave store by
 * `runPortalNextEnemySizeSystem` (which drives it off the world's pending
 * spawn entities) and read by the portals to ease their size to the specific
 * enemy about to emerge.
 */
export type PortalNextEnemySizes = Record<number, number | null>;
