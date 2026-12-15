/**
 * Shared pinch-zoom state between the camera (which drives the two-finger
 * pinch) and the board's pick surface (which must not treat a pinch's
 * pointerup as a placement click). A module-level flag is the cheapest way
 * to bridge the two: both live for the whole game scene, and the value is
 * only ever read/written from event handlers.
 */

let pinchSuppressedUntil = 0;

/** Marks the next click as part of a just-ended pinch (suppresses it). */
export const suppressNextBoardClick = () => {
  pinchSuppressedUntil = performance.now() + 350;
};

/** Whether a board click should be swallowed because it ended a pinch. */
export const isBoardClickPinchSuppressed = (): boolean =>
  performance.now() < pinchSuppressedUntil;
