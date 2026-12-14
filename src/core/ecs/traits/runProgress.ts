import { trait } from "koota";

/**
 * The run's wave progress: `currentWave` is the wave number the run is on
 * (0 = the initial build phase, before wave 1 has started). It lives on the
 * per-run `IsRun` entity — the wave system and the wave actions read/write it
 * from the world, and the HUD/GUI read it through `useTrait` — instead of the
 * level store, which keeps the simulation's wave logic off zustand.
 *
 * The tag is carried by the `IsRun` entity itself (spawned by `runActions`,
 * destroyed on run teardown), so the trait's lifetime is the run's lifetime.
 */
export const WaveCounter = trait({ currentWave: 0 });