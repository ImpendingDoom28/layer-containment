import { trait } from "koota";

/**
 * The run's wave progress (`currentWave`; 0 = the initial build phase). Lives on
 * the per-run `IsRun` entity, so the trait's lifetime is the run's lifetime.
 */
export const WaveCounter = trait({ currentWave: 0 });
