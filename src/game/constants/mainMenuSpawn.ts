/**
 * The main menu's ambient enemy-spawn knobs. The menu does not run waves —
 * it streams a continuous trickle of enemies across the level for backdrop —
 * so its spawn pacing (random interval, max concurrent) is its own config,
 * separate from the wave queue. Owned by core (not the scene) because the
 * spawn logic itself now lives in `runMainMenuAmbientSpawnSystem`.
 */
export const MAIN_MENU_ENEMY_SPAWN_CONFIG = {
  maxEnemies: 50,
  spawnIntervalMax: 2,
  spawnIntervalMin: 0.5,
  speedDivisor: 20,
};
