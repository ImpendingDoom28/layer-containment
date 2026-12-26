// The level registry — the single source of truth for every level id the
// game ships. The `LevelConfigFiles` union and the service worker's precache
// list are derived from this list.
export const PLAYABLE_LEVEL_IDS = [
  "level_1",
  "level_2",
  "level_3",
  "level_4",
  "level_5",
  "level_6",
] as const;

// Level files that ship but are not playable from the menu.
export const NON_PLAYABLE_LEVEL_IDS = [
  "level_main",
  "level_testing",
  "stress",
] as const;

// Every level config file the game ships, in registry order.
export const LEVEL_CONFIG_FILE_IDS = [
  ...PLAYABLE_LEVEL_IDS,
  ...NON_PLAYABLE_LEVEL_IDS,
] as const;

// Cache-buster for every level config fetch and its service-worker precache
// entry (public/sw.js, src/core/configs/levelConfig.ts). Bump it whenever a
// level config's *contents* change without its URL changing: the SW version
// hash covers the URL list, so a content-only edit keeps the old cached copy
// alive on returning clients until the hash changes. Model URLs in
// src/constants/models.ts bump per-asset `?v=N` instead, because each asset
// has its own version history.
export const LEVEL_CONFIG_CACHE_BUST = 1;

export type PlayableLevelId = (typeof PLAYABLE_LEVEL_IDS)[number];

// Level ids accepted by the game scene / level loader.
export type AnyPlayableLevelId = PlayableLevelId | "stress";
