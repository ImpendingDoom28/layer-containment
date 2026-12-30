import type { SimClock } from "../../game/session/types";

// Bridge from the session's simulation clock to DOM components outside the
// Canvas (the HUD boss bar countdown). `GamePage` registers the clock on mount;
// the value is read live for display only, so a one-frame-stale read is
// invisible.

let simClock: SimClock | null = null;

/** Registers the session's simulation clock (or `null` to clear it). */
export const setSimClock = (clock: SimClock | null): void => {
  simClock = clock;
};

/** The session's current simulation time (seconds), or 0 before registration. */
export const getSimTime = (): number => simClock?.now() ?? 0;

/** Whether a session's sim clock is registered (false outside a session,
 * e.g. the main menu — consumers fall back to their own clock there). */
export const isSimClockRegistered = (): boolean => simClock !== null;
