/**
 * The pick surface must not treat a pinch's pointerup as a placement click.
 * Suppression is tied to the gesture, not a time window.
 */

let pinchReleasePending = false;

export const suppressNextBoardClick = () => {
  pinchReleasePending = true;
};

export const resetBoardClickSuppression = () => {
  pinchReleasePending = false;
};

export const isBoardClickPinchSuppressed = (): boolean => pinchReleasePending;
