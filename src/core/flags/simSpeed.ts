// Simulation fast-forward factor for the e2e suite, set by Playwright via
// `window.__SIM_SPEED__`. Defaults to 1 (real time) in the production build.
export const SIM_SPEED: number = (() => {
  if (typeof window === "undefined") return 1;
  const raw = (window as { __SIM_SPEED__?: number | string }).__SIM_SPEED__;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) && value >= 1 ? value : 1;
})();
