// Micro camera punch for big events, reusing the denied-action camera shake
// machinery at a smaller amplitude over a longer window. Amplitudes are in
// world units (the denied shake uses 0.09).
//
// The amplitudes were tuned on the old rig (~25 world units from the field,
// 40° fov). The fixed rig sits much closer, so the amplitudes scale with the
// live camera distance and fov below — an explosion reads as the same
// on-screen kick at any zoom, instead of growing as the camera moved in.
// The base amplitudes are deliberately small: the kick is a subtle accent,
// not a shake — at the rig's resting distance (~14 units, 45° fov) the
// explosion reads as ~0.6 px of movement on a 1080p screen.
export const CAMERA_PUNCH_REFERENCE_DISTANCE = 25;
export const CAMERA_PUNCH_REFERENCE_FOV_DEG = 40;

export const CAMERA_PUNCH_EXPLOSION_DURATION_MS = 90;
export const CAMERA_PUNCH_EXPLOSION_AMPLITUDE = 0.012;

export const CAMERA_PUNCH_BASE_DAMAGE_DURATION_MS = 140;
export const CAMERA_PUNCH_BASE_DAMAGE_AMPLITUDE = 0.016;

// The level-load comet strike: a longer, softer kick than an explosion.
export const CAMERA_PUNCH_COMET_IMPACT_DURATION_MS = 130;
export const CAMERA_PUNCH_COMET_IMPACT_AMPLITUDE = 0.014;
export const COMET_APPROACH_SHAKE_AMPLITUDE = 0.18;
export const COMET_IMPACT_SHAKE_AMPLITUDE = 0.28;
export const COMET_IMPACT_SHAKE_DURATION_MS = 240;

/** Fallback world position for punches without a hit location (the field center). */
export const CAMERA_PUNCH_ORIGIN = { x: 0, y: 0, z: 0 } as const;
