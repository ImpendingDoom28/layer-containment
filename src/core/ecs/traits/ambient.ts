import { trait, type TraitRecord } from "koota";

// Tags the main menu's ambient spawner.
export const IsAmbientSpawner = trait();

/**
 * `lastSpawnAt` is the simulation time of the last ambient spawn; seeding it
 * at zero means the first spawn waits a full random interval from sim time 0.
 */
export const AmbientSpawnState = trait({ lastSpawnAt: 0 });
export type AmbientSpawnStateData = TraitRecord<typeof AmbientSpawnState>;
