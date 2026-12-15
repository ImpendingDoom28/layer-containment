/**
 * Shared pinch-zoom state between the camera (which drives the two-finger
 * pinch) and the board's pick surface (which must not treat a pinch's
 * pointerup as a placement click). A module-level flag is the cheapest way
 * to bridge the two: both live for the whole game scene, and the value is
 * only ever read/written from event handlers.
 *
 * Suppression is tied to the pinch gesture, not a time window: it is armed
 * when a pinch ends and disarmed by the next pointerdown (a fresh gesture),
 * so only the pinch's own release click is swallowed. A deliberate click a
 * moment after the pinch — preceded by its own pointerdown — still places.
 */

let pinchReleasePending = false;

/** Marks the pinch's release click as one to swallow (called when a pinch ends). */
export const suppressNextBoardClick = () => {
  pinchReleasePending = true;
};

/** Clears any pending suppression — called on pointerdown, a fresh gesture. */
export const resetBoardClickSuppression = () => {
  pinchReleasePending = false;
};

/** Whether a board click should be swallowed because it ended a pinch. */
export const isBoardClickPinchSuppressed = (): boolean => pinchReleasePending;
