export const TOWER_TYPES = [
  "basic",
  "slow",
  "brl",
  "laser",
  "relay",
  "chain",
  "sniper",
] as const;
export const ENEMY_TYPES = [
  "basic",
  "fast",
  "tank",
  "medic",
  "splitter",
  "phantom",
  "corrupter",
] as const;
export const ENEMY_UPGRADE_IDS = [
  "armored",
  "swift",
  "slowResistance",
  "regenerating",
  "reinforcements",
  "missingOut",
] as const;
export const TOWER_TARGETING_MODES = [
  "nearest",
  "furthest",
  "lowest",
  "highest",
  "focused",
] as const;
export const PROJECTILE_TYPES = [
  "aoe",
  "single",
  "beam",
  "chain",
  "rocket",
] as const;
