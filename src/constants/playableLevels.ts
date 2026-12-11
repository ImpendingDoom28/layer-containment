/**
 * The level registry — the single source of truth for every level id the
 * game ships (the playable sectors plus the non-playable level files).
 *
 * Adding a level means adding one id here: the `LevelConfigFiles` union in
 * `src/core/configs/levelConfig.ts` is derived from this list, and the
 * service worker's precache list is generated from it at build time
 * (the `vite:inject-sw-level-ids` plugin rewrites the emitted `sw.js`), so
 * no other file needs editing.
 */
export const PLAYABLE_LEVEL_IDS = [
  "level_1",
  "level_2",
  "level_3",
  "level_4",
  "level_5",
  "level_6",
] as const;

/**
 * Level files that ship but are not playable from the menu: the main-menu
 * scene, the 3D asset showcase, and the performance stress-test level (the
 * last is only wired up through the dedicated `stress/index.stress.html`
 * entry and is never reachable from the main menu in the default build).
 */
export const NON_PLAYABLE_LEVEL_IDS = [
  "level_main",
  "level_testing",
  "stress",
] as const;

/** Every level config file the game ships, in registry order. */
export const LEVEL_CONFIG_FILE_IDS = [
  ...PLAYABLE_LEVEL_IDS,
  ...NON_PLAYABLE_LEVEL_IDS,
] as const;

export type PlayableLevelId = (typeof PLAYABLE_LEVEL_IDS)[number];

/**
 * Level ids accepted by the game scene / level loader (the playable sectors
 * plus the stress-test level).
 */
export type AnyPlayableLevelId = PlayableLevelId | "stress";
