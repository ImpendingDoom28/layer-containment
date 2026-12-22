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

// The title camera's elevation above the sphere's equator plane: 55° — 35° off
// the pole-on axis. Straight down the pole the planet reads as a flat disk (the
// pole fills the frame, no terminator, no limb); at this angle the lit cap and
// the shadowed rim give the sphere its depth, and the planet's spin sweeps
// surface features across the view instead of rotating in place.
const MENU_TITLE_ELEVATION = (55 * Math.PI) / 180;

// The title pose's distance factor: the whole-sphere framing margin widened for
// the tilted view. Pole-on, `framingMargin` (1.15) fits the sphere exactly;
// off-axis the sphere's centre drops below the view axis by a few degrees, so
// the camera pulls back further to keep the whole planet in frame.
const MENU_TITLE_DISTANCE_FACTOR = 1.75;

// The azimuth of the title camera, around the sphere's vertical axis. The
// camera looks at the pole from this direction; with the world up-vector the
// spin axis would still project as a near-vertical screen line, so the pose
// also applies a roll (below) to lean it. This azimuth sits opposite the key
// light (world +X/+Z), so the terminator crosses the visible disc: the lit cap
// rakes across one side and the shadowed rim falls away on the other, giving
// the sphere its depth instead of a flat, front-lit disc.
const MENU_TITLE_AZIMUTH = (20 * Math.PI) / 180;

// The title camera's roll around its view axis. A `lookAt` with the world up
// always keeps the pole (the spin axis) pointing up-screen, so without this
// roll the planet's spin reads as an in-place twirl. Rolling ~30° leans the
// axis to the screen's bottom-left → top-right diagonal the planet's rotation
// should read as. The camera holds this pose while the title screen is up; the
// flight captures the live pose and the descent eases the roll back to level
// (see `MainMenuCamera`).
export const MENU_TITLE_ROLL = (30 * Math.PI) / 180;

/**
 * The title pose's camera position: high above and off to the side of the
 * planet's north pole, at the same whole-sphere framing distance as
 * `getMenuTitleHeight` but placed at an elevation/azimuth on the sphere's
 * surface so the camera looks at the pole at an angle instead of straight down
 * it. The whole sphere stays inside the fov cone (the framing margin covers
 * every direction).
 */
export const getMenuTitleCameraPosition = (
  radius: number
): { x: number; y: number; z: number } => {
  // Distance from the sphere's centre that frames the whole planet at
  // `MENU_CAMERA_FOV` (the sphere subtends the fov's half-angle cone:
  // distance = radius / sin(fov/2)), times the tilted-view distance factor.
  const centreY = getPlanetSphereMeshPositionY(radius);
  const distance =
    (radius / Math.sin(((MENU_CAMERA_FOV * Math.PI) / 180) / 2)) *
    MENU_TITLE_DISTANCE_FACTOR;
  // The camera sits `ELEVATION` above the equator plane, measured from the
  // sphere's centre — the same reference the whole-sphere framing uses. The
  // vertical component is then `distance * sin(elevation)`, which keeps the
  // camera high above the pole (the pole sits just below the world origin).
  const horizontal = distance * Math.cos(MENU_TITLE_ELEVATION);
  return {
    x: horizontal * Math.cos(MENU_TITLE_AZIMUTH),
    y: centreY + distance * Math.sin(MENU_TITLE_ELEVATION),
    z: horizontal * Math.sin(MENU_TITLE_AZIMUTH),
  };
};

// The title-screen exit buffer (HUDMainMenuIntro): the DOM text hands over to
// the 3D title text once the flight starts (no DOM fade), so this is only the
// safety timeout for the exit notification if `animationend` never arrives.
export const MAIN_MENU_INTRO_FADE_MS = 500;

// The main menu's ambient enemy-spawn knobs (`MAIN_MENU_ENEMY_SPAWN_CONFIG`)
// live in `src/constants/mainMenuSpawn.ts` — they belong to the spawn system
// (core), not the scene.
