/**
 * The fixed top-down camera controls: a locked pitch (the board reads as a
 * map, towers still read as 3D), a dolly-height zoom driven by the wheel /
 * trackpad pinch / touch pinch, and edge panning — the pointer riding a
 * screen border (including the corners) drags the camera in that direction.
 */

/**
 * The locked pitch, in radians from horizontal (~65°): close to top-down so
 * the board reads as a map, tilted enough that tower models keep their 3D
 * read. Negative because three.js cameras look down their local -Z, so a
 * negative X rotation tilts the view down toward the board.
 */
export const CAMERA_FIXED_PITCH_RAD = (-65 * Math.PI) / 180;

/**
 * The locked yaw, in radians: the whole rig is turned 30° about the vertical
 * axis so the board reads at a slight angle rather than axis-aligned. The pan
 * directions are rotated by this yaw too (see `GameCamera`), so "screen
 * right/up" still map to the board's on-screen axes.
 */
export const CAMERA_FIXED_YAW_RAD = (30 * Math.PI) / 180;

/**
 * The camera sits above and behind the board center along the reverse of its
 * look direction, so the board stays centered in frame at any zoom height:
 * the horizontal component of the look direction is `cos(pitch)` and the
 * vertical is `sin(pitch)` (the yaw cancels in the ratio), so the camera's
 * horizontal offset tracks its height by `cos(65°)/sin(65°)`, split across the
 * X and Z axes by the yaw, to keep the board centered as it zooms.
 */
export const CAMERA_ZOOM_Z_RATIO =
  Math.cos((65 * Math.PI) / 180) / Math.sin((65 * Math.PI) / 180);

/**
 * The camera's resting height on level load (inside the zoom range). The
 * 30° yaw widens the board's on-screen footprint, so the field of view is
 * widened too (`CAMERA_FOV`) to keep the whole board framed from this height.
 */
export const CAMERA_START_HEIGHT = 26;

/**
 * The zoom bounds, in camera height (world units). The minimum zooms in close
 * enough to read individual towers; the maximum pulls back to a wide overview.
 * The whole board is fully framed from ~26 up (with the widened field of
 * view); below that the view crops to the area around the pan target.
 */
export const CAMERA_ZOOM_MIN_HEIGHT = 10;
export const CAMERA_ZOOM_MAX_HEIGHT = 34;

/**
 * The camera's field of view (degrees). Widened from the default 40 so the
 * 30° yaw's wider board footprint still frames the whole 20x20 board at the
 * (lowered) start height.
 */
export const CAMERA_FOV = 58;

/**
 * Exponential-damping rate (1/s) the camera height follows its zoom target
 * at — the "ease-in" glide: fast at first, settling as it approaches.
 */
export const CAMERA_ZOOM_DAMP_LAMBDA = 6;

/**
 * Wheel zoom tuning. `deltaMode` pixels are scaled by this factor (100 px of
 * scrolling ≈ one notch ≈ one world unit of height); `deltaMode` lines and
 * pages (and macOS trackpad pinch deltas) use the per-event constants.
 */
export const CAMERA_ZOOM_WHEEL_PIXEL_FACTOR = 0.01;
export const CAMERA_ZOOM_WHEEL_LINE_UNITS = 1;
export const CAMERA_ZOOM_WHEEL_PAGE_UNITS = 10;
/** macOS delivers trackpad pinch as wheel events with `ctrlKey` set; these
 * are much smaller deltas than a mouse wheel, so they get their own scale. */
export const CAMERA_ZOOM_PINCH_PIXEL_FACTOR = 0.05;
export const CAMERA_ZOOM_PINCH_LINE_UNITS = 0.5;
export const CAMERA_ZOOM_PINCH_PAGE_UNITS = 2;

/**
 * Touch pinch: the camera height follows the finger distance ratio, scaled by
 * a zoom strength (1 = 1:1 with the pinch).
 */
export const CAMERA_ZOOM_TOUCH_STRENGTH = 1.2;

/**
 * Edge pan: the pointer must ride within this many pixels of a screen border
 * before the camera starts moving, and the speed ramps linearly to the full
 * WASD-equivalent speed at the border itself (the camera's `movementSpeed`).
 * Diagonals are normalized, so a corner moves at the same speed as an edge.
 */
export const CAMERA_EDGE_PAN_ZONE_PX = 40;

/**
 * Extra speed for the horizontal (left/right) component of edge panning, so
 * riding a left/right border — or a corner — sweeps across the board faster
 * than the vertical component. Applied to the edge-pan contribution only, so
 * the WASD / D-pad keyboard speed is unchanged.
 */
export const CAMERA_EDGE_PAN_HORIZONTAL_SPEED = 1.6;
