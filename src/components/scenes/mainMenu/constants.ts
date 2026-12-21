import { getPlanetSphereMeshPositionY } from "../../../utils/planetSurfaceMapping";

// The menu camera's field of view: the R3F default (the Canvas never sets one,
// so the default camera is built with 75°). The title pose is framed against
// this fov (see `getMenuTitleHeight`).
export const MENU_CAMERA_FOV = 75;

// The menu rig's orbit pose: a short hop above the north pole, looking down
// at the board's centre.
export const MAIN_MENU_CAMERA_CONFIG = {
  angleSpeed: 0.04,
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
 * frames the whole planet at `MENU_CAMERA_FOV` (the sphere subtends the fov's
 * half-angle cone: distance = radius / sin(fov/2)), times the framing margin,
 * measured from the sphere's centre (the pole sits slightly below the origin,
 * see `GROUND_POLE_EPSILON`).
 */
export const getMenuTitleHeight = (radius: number): number => {
  const centreY = getPlanetSphereMeshPositionY(radius);
  return (
    (radius / Math.sin(((MENU_CAMERA_FOV * Math.PI) / 180) / 2)) *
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

// The title-screen exit fade (HUDMainMenuIntro): the logo and the prompt move
// toward the camera (scale up and drift) as the intro flight descends, so the
// camera reads as flying through the logo. The fade spans the flight's duration
// (the text is still approaching when the camera passes it), not a quick blink.
export const MAIN_MENU_INTRO_FADE_MS =
  MAIN_MENU_INTRO_CAMERA_CONFIG.durationSeconds * 1000;

export const UI_INTRO_FADE_OUT_ANIMATION_NAME = "ui-intro-fade-out";

// The main menu's ambient enemy-spawn knobs (`MAIN_MENU_ENEMY_SPAWN_CONFIG`)
// live in `src/constants/mainMenuSpawn.ts` — they belong to the spawn system
// (core), not the scene.
