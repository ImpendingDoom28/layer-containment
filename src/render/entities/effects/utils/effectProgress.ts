/** Simulation seconds in, normalized lifetime out. The pose can be chosen separately. */
export const getEffectProgress = (
  now: number,
  startedAt: number,
  duration: number
): number =>
  duration > 0 ? Math.min(1, Math.max(0, (now - startedAt) / duration)) : 1;
