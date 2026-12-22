// Micro camera punch for big events, reusing the denied-action camera shake
// machinery at a smaller amplitude over a longer window. Amplitudes are in
// world units (the denied shake uses 0.09).

export const CAMERA_PUNCH_EXPLOSION_DURATION_MS = 150;
export const CAMERA_PUNCH_EXPLOSION_AMPLITUDE = 0.05;

export const CAMERA_PUNCH_BASE_DAMAGE_DURATION_MS = 220;
export const CAMERA_PUNCH_BASE_DAMAGE_AMPLITUDE = 0.07;

// The level-load comet strike: a longer, softer kick than an explosion.
export const CAMERA_PUNCH_COMET_IMPACT_DURATION_MS = 200;
export const CAMERA_PUNCH_COMET_IMPACT_AMPLITUDE = 0.06;

/** Fallback world position for punches without a hit location (the field center). */
export const CAMERA_PUNCH_ORIGIN = { x: 0, y: 0, z: 0 } as const;
