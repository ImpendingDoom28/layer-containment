import { trait, type TraitRecord } from "koota";

/**
 * Tags the main menu's ambient spawner — the scene that streams backdrop
 * enemies across the level (no waves, no portals). One entity while the menu
 * is mounted; destroyed on unmount so the pacing state resets on teardown.
 */
export const IsAmbientSpawner = trait();

/**
 * SoA. `lastSpawnAt` is the simulation time of the last ambient spawn; `0`
 * (the default) means "none yet" — seeding it at zero (not `-1`) means the
 * first frame is never immediately due: the first spawn waits a full random
 * interval from sim time 0, exactly the scene's original `lastSpawnTime = 0`.
 * Only the last timestamp is state because each spawn rolls a fresh interval.
 */
export const AmbientSpawnState = trait({ lastSpawnAt: 0 });
export type AmbientSpawnStateData = TraitRecord<typeof AmbientSpawnState>;
