/**
 * The "paused" look: the world darkens and desaturates under a vignette
 * while the camera eases into a tighter frame, so the frozen scene reads
 * as a held photograph rather than a frozen simulation.
 */
/**
 * The pause fov is expressed as a tightening of the camera's *current* base
 * fov (see `CAMERA_FOV`), not an absolute value, so it stays consistent no
 * matter how the base field of view is tuned. `PAUSE_FOV_TIGHTEN` is how many
 * degrees narrower the view gets while paused.
 */
export const PAUSE_FOV_TIGHTEN = 2;
export const PAUSE_FOV_DAMP_LAMBDA = 5;
