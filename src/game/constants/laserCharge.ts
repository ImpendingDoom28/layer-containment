// Shared by the combat gate and the aperture glow.
export const LASER_CHARGE_DURATION = 0.32;

// The internal light path and the outgoing beam are visible together.
export const LASER_DISCHARGE_DURATION = 0.15;

export const isLaserDischarging = (firedAt: number, time: number): boolean =>
  firedAt > 0 && time < firedAt + LASER_DISCHARGE_DURATION;
