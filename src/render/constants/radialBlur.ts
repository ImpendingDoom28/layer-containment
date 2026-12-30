/** Radial camera-move blur: a light smear growing with the camera's linear and angular velocity. Off under `prefers-reduced-motion` and via the "Motion blur (camera)" quality setting. */
/** Peak smear, in screen-space UV offset (fraction of the viewport half-width). */
export const RADIAL_BLUR_MAX_OFFSET_UV = 0.01;

/** Linear speed (u/s) below which no blur applies; set low so any real pan shows a hint (full-throttle pan is ~10 u/s). */
export const RADIAL_BLUR_LINEAR_THRESHOLD_UNITS_S = 0.3;

/** Linear speed (u/s) at peak smear from panning; slightly below the full-throttle speed (10) so a hard pan saturates the ramp. */
export const RADIAL_BLUR_LINEAR_MAX_UNITS_S = 8.0;

/** Angular velocity (rad/s) below which no blur applies from rotation. */
export const RADIAL_BLUR_ANGULAR_THRESHOLD_RAD_S = 0.3;

/** Angular velocity (rad/s) at peak smear from turning alone. */
export const RADIAL_BLUR_ANGULAR_MAX_RAD_S = 4.0;

/** Attack time-constant (1/s): ~0.055s ≈ 3 frames at 60 fps. */
export const RADIAL_BLUR_ATTACK_LAMBDA = 18;

/** Release time-constant (1/s): slower than the attack so the tail lingers ~1–2 frames before the view snaps crisp. */
export const RADIAL_BLUR_RELEASE_LAMBDA = 9;

/** Strength below which the effect is treated as off. */
export const RADIAL_BLUR_STRENGTH_EPSILON = 0.015;
