export const MAIN_MENU_CAMERA_CONFIG = {
  angleSpeed: 0.04,
  height: 3.5,
  radius: 10,
};

// The intro flight: the camera starts high above the planet, looking down at
// its centre (the planet fills the lower frame behind the logo), then descends
// to the orbiting menu rig's start pose over `durationSeconds`. `easeStart`/
// `easeEnd` are the fractions of the flight spent easing in and out (the
// middle cruises at full speed). The planet's radius is 20 × the board's
// world size (see `getPlanetRadius`), so the board (20×1 tiles) reads as a
// large disc from `startRadius`.
export const MAIN_MENU_INTRO_CAMERA_CONFIG = {
  startHeight: 9,
  startRadius: 19,
  durationSeconds: 5,
  easeStart: 0.18,
  easeEnd: 0.42,
};

// The title-screen exit fade (HUDMainMenuIntro): the logo and the prompt
// slide up and out once the player presses a key.
export const MAIN_MENU_INTRO_FADE_MS = 500;

export const UI_INTRO_FADE_OUT_ANIMATION_NAME = "ui-intro-fade-out";

// The main menu's ambient enemy-spawn knobs (`MAIN_MENU_ENEMY_SPAWN_CONFIG`)
// live in `src/constants/mainMenuSpawn.ts` — they belong to the spawn system
// (core), not the scene.
