import type { SimClock } from "../session/simClock";

// A bridge from the session's simulation clock to DOM components that live
// outside the Canvas and therefore can't reach `session.clock` directly (the
// HUD boss bar is the one such consumer: its phase countdown).
//
// The session owns its clock (pure TS). `GamePage` registers it here on mount
// (`setSimClock`); the DOM side reads `getSimTime()` (which is
// `session.clock.now`) via `useSimTimeRaf` (requestAnimationFrame polling).
// There is no per-frame push and no separate "last sim time" to keep in sync
// — the clock is the single source of truth and the value is read live from
// it. (This replaces the old `SimTimeTracker`, which pushed the scene's view
// clock into a module-level `let` once per rendered frame.)
//
// The value is only ever read for display (the countdown), never for game
// logic, so a one-frame-stale read is invisible.

let simClock: SimClock | null = null;

/** Registers the session's simulation clock (or `null` to clear it). */
export const setSimClock = (clock: SimClock | null): void => {
  simClock = clock;
};

/**
 * The session's current simulation time (seconds), or 0 before a session's
 * clock is registered (no run in progress).
 */
export const getSimTime = (): number => simClock?.now() ?? 0;
