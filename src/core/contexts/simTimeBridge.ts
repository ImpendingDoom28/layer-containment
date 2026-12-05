// A bridge from the in-Canvas pause-aware simulation clock to DOM components
// that live outside the Canvas and therefore can't use `useSimulationClock`
// (the HUD boss bar is the one such consumer: its phase countdown). A tiny
// tracker mounted inside the `SimulationClockProvider` (see
// `SimTimeTracker`) refreshes the singleton once per rendered frame; the DOM
// side reads it via `useSimTimeRaf` (requestAnimationFrame polling).
//
// The value is only ever read for display (the countdown), never for game
// logic, so a one-frame-stale read is invisible.

let lastSimTime = 0;

export const setLastSimTime = (timeSeconds: number): void => {
  lastSimTime = timeSeconds;
};

export const getLastSimTime = (): number => lastSimTime;
