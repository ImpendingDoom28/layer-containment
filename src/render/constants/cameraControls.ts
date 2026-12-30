/** Fixed top-down camera controls: locked pitch, dolly-height zoom, and edge panning. */

/** Locked pitch, radians. Negative because three.js cameras look down their local -Z. */
export const CAMERA_FIXED_PITCH_RAD = (-45 * Math.PI) / 180;

/** Locked yaw, radians; pan directions are rotated by this yaw too (see `GameCamera`). */
export const CAMERA_FIXED_YAW_RAD = (-150 * Math.PI) / 180;

/** Horizontal offset tracks height by cos(45°)/sin(45°) so the board stays centered at any zoom. */
export const CAMERA_ZOOM_Z_RATIO =
  Math.cos((45 * Math.PI) / 180) / Math.sin((45 * Math.PI) / 180);

/** Resting height on level load (inside the zoom range). */
export const CAMERA_START_HEIGHT = 10;

/** Zoom bounds, in camera height (world units); the whole board is framed from ~10 up. */
export const CAMERA_ZOOM_MIN_HEIGHT = 5;
export const CAMERA_ZOOM_MAX_HEIGHT = 15;

/** Field of view (degrees), tuned so the whole board is framed at the resting height. */
export const CAMERA_FOV = 45;

/** Exponential-damping rate (1/s) the camera height follows its zoom target at. */
export const CAMERA_ZOOM_DAMP_LAMBDA = 6;

/** Wheel zoom tuning: 100 px of scrolling ≈ one notch ≈ one world unit of height. */
export const CAMERA_ZOOM_WHEEL_PIXEL_FACTOR = 0.01;
export const CAMERA_ZOOM_WHEEL_LINE_UNITS = 1;
export const CAMERA_ZOOM_WHEEL_PAGE_UNITS = 10;
/** macOS trackpad pinch arrives as wheel events with `ctrlKey` set (much smaller deltas). */
export const CAMERA_ZOOM_PINCH_PIXEL_FACTOR = 0.05;
export const CAMERA_ZOOM_PINCH_LINE_UNITS = 0.5;
export const CAMERA_ZOOM_PINCH_PAGE_UNITS = 2;

/** Touch pinch strength (1 = 1:1 with the finger distance ratio). */
export const CAMERA_ZOOM_TOUCH_STRENGTH = 1.2;

/** Edge pan: the pointer must ride within this many pixels of a border before the camera moves. */
export const CAMERA_EDGE_PAN_ZONE_PX = 40;

/** Extra speed for the horizontal component of edge panning only (keyboard speed unchanged). */
export const CAMERA_EDGE_PAN_HORIZONTAL_SPEED = 1.6;

/** Pan clamp: the target may ride this many world units past the grid edge.
 * Keeps the board in view at max zoom instead of letting the camera drift off
 * the grid. */
export const CAMERA_PAN_EDGE_MARGIN = 2;
