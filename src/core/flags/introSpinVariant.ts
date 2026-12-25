/**
 * The `?spin=` URL flag: which intro-screen planet-spin variant to show. Read
 * once at boot from the location search (or hash, for the packaged app's
 * router), the same way as `isDebugFlag`. The variants are comparison builds
 * for the title screen — pick the one that reads best and the rest go away.
 *
 * - `none` (default): the planet's own clockwise spin about its pole only.
 * - `tumble`: spin plus a slow roll about a horizontal screen axis, so the
 *   planet's face rolls outward toward the camera.
 * - `tilt`: the spin axis tipped toward the camera, so the planet presents its
 *   face as it spins.
 * - `screen`: spin plus a roll about the camera's line-of-sight axis, so the
 *   surface rotates within the screen like a wheel.
 */
export type IntroSpinVariant = "none" | "tumble" | "tilt" | "screen";

const INTRO_SPIN_VARIANTS: readonly IntroSpinVariant[] = [
  "none",
  "tumble",
  "tilt",
  "screen",
];

const readIntroSpinVariant = (): IntroSpinVariant => {
  try {
    if (typeof window === "undefined") return "none";
    const flags = new URLSearchParams(window.location.search);
    const raw = flags.get("spin") ?? "";
    return (INTRO_SPIN_VARIANTS as readonly string[]).includes(raw)
      ? (raw as IntroSpinVariant)
      : "none";
  } catch {
    return "none";
  }
};

export const introSpinVariant = readIntroSpinVariant();