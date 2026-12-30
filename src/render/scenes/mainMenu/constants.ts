import { Vector3 } from "three";

import { getPlanetSphereMeshPositionY } from "../../../game/level/planetSurfaceMapping";

// The menu camera's field of view: the R3F default (the Canvas never sets one,
// so the default camera is built with 75°). The title pose is framed against
// this fov (see `getMenuTitleHeight`).
export const MENU_CAMERA_FOV = 75;

// The menu rig's pose: a short hop above the north pole, looking down at the
// board's centre. The camera rides the planet's surface — no orbit.
export const MAIN_MENU_CAMERA_CONFIG = {
  radius: 10,
  height: 3.5,
};

// The intro flight: the camera starts far above the planet's north pole with
// the whole sphere framed (the logo floats in front of the planet, which sits
// small and complete in the lower frame), then descends to the orbiting menu
// rig's start pose over `durationSeconds`.
export const MAIN_MENU_INTRO_CAMERA_CONFIG = {
  durationSeconds: 5,
  // The whole-sphere framing margin: the sphere subtends a slightly smaller
  // cone than the vertical fov, so the planet sits complete with a rim of sky
  // around it.
  framingMargin: 1.15,
  // The spiral's start radius, in units of the planet radius: a small offset
  // so the descent curves instead of dropping straight down.
  startRadiusFactor: 0.05,
};

/**
 * The title pose's camera height: the distance from the sphere's centre that
 * frames the whole planet, times the framing margin, measured from the sphere's
 * centre (the pole sits slightly below the origin, see
 * `GROUND_POLE_EPSILON`).
 *
 * The framing uses the NARROWER of the vertical and horizontal fov, so the
 * sphere fits on portrait viewports too: a 9:16 screen's horizontal half-fov
 * (~23°) is narrower than the vertical one (~37.5°), and framing against the
 * vertical fov alone would clip both sides of the planet. `aspect` is the
 * viewport's width/height ratio; the horizontal fov is derived from it
 * (`2 * atan(tan(vFov/2) * aspect)`).
 */
export const getMenuTitleHeight = (radius: number, aspect: number): number => {
  const vFovRad = (MENU_CAMERA_FOV * Math.PI) / 180;
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
  const fovRad = Math.min(vFovRad, hFovRad);
  const centreY = getPlanetSphereMeshPositionY(radius);
  return (
    (radius / Math.sin(fovRad / 2)) *
      MAIN_MENU_INTRO_CAMERA_CONFIG.framingMargin +
    centreY
  );
};

/**
 * The title pose's spiral radius: a small fraction of the planet radius, so
 * the descent from the title pose to the orbit pose curves instead of dropping
 * straight down.
 */
export const getMenuTitleRadius = (radius: number): number =>
  radius * MAIN_MENU_INTRO_CAMERA_CONFIG.startRadiusFactor;

// The title-screen exit buffer (HUDMainMenuIntro): the DOM text hands over to
// the 3D title text once the flight starts (no DOM fade), so this is only the
// safety timeout for the exit notification if `animationend` never arrives.
export const MAIN_MENU_INTRO_FADE_MS = 500;

// The main menu's ambient enemy-spawn knobs (`MAIN_MENU_ENEMY_SPAWN_CONFIG`)
// live in `src/game/constants/mainMenuSpawn.ts` — they belong to the spawn system
// (core), not the scene.

// The intro's presentation tilt: the planet's spin axis leans toward the
// camera by this much (radians, ~14°), so the planet turns while presenting
// its face to the viewer instead of spinning flat about its pole. The lean is
// the planet's OWN orientation — captured once and frozen (see `PlanetSpin`) —
// and the intro flight moves the CAMERA to the base on the tilted planet
// instead of rotating the planet for the camera (see `MainMenuCamera`).
export const INTRO_TILT_MAX_ANGLE = 0.25;

const tiltSpinAxis = new Vector3(0, 1, 0);
const tiltAzimuth = new Vector3();

/**
 * The tilt axis for the intro's presentation lean: the spin axis crossed with
 * the camera's horizontal direction (its azimuth) — rotating the spin axis
 * about it tips the pole TOWARD the camera (the pole moves along Y × azimuth,
 * which points at the camera's side). The camera sits almost exactly on the
 * spin axis at the title pose (above the pole), so the axis comes from the
 * camera's azimuth, which is well defined even then; a cross product with the
 * view direction would vanish. Returns false when the azimuth is degenerate
 * (the camera sits exactly on the spin axis with no horizontal offset).
 */
export const getIntroTiltAxis = (
  out: Vector3,
  azimuthX: number,
  azimuthZ: number
): boolean => {
  const length = Math.hypot(azimuthX, azimuthZ);
  if (length <= 1e-6) return false;
  tiltAzimuth.set(azimuthX / length, 0, azimuthZ / length);
  out.crossVectors(tiltSpinAxis, tiltAzimuth);
  return true;
};
