import type { SimulationFrame } from "./types";

export type SimulationPipelineSystems = {
  applySlow: (simulationTimeSeconds: number) => void;
  applyPhase: (simulationTimeSeconds: number) => void;
  applyEffects: () => void;
  settleEnemyDeaths: (simulationTimeSeconds: number) => void;
  splitEnemies: () => void;
  pathSwap: (simulationTimeSeconds: number) => void;
  moveEnemies: (frame: SimulationFrame) => void;
  healEnemies: (simulationTimeSeconds: number) => void;
  fireTowers: (frame: SimulationFrame) => void;
  updateProjectiles: (frame: SimulationFrame) => void;
  applyDamage: () => void;
  requestBaseDefeat: () => void;
  resolveBaseDefeat: () => void;
  updateWaves: (frame: SimulationFrame) => void;
  foldStats: () => void;
};

export const runSimulationPipeline = (
  frame: SimulationFrame,
  systems: SimulationPipelineSystems
): void => {
  if (frame.canResolveGameplay) {
    systems.applySlow(frame.simulationTimeSeconds);
    // The phase toggle runs with the other gameplay-resolving systems (it
    // freezes on pause, like slow expiry and heal pulses) and before movement
    // so the frame's movement uses the fresh solid/phase speed.
    systems.applyPhase(frame.simulationTimeSeconds);
    systems.healEnemies(frame.simulationTimeSeconds);
  }
  systems.applyEffects();
  systems.settleEnemyDeaths(frame.simulationTimeSeconds);
  systems.splitEnemies();
  systems.pathSwap(frame.simulationTimeSeconds);
  systems.moveEnemies(frame);
  if (frame.canResolveGameplay) {
    systems.fireTowers(frame);
  }
  systems.updateProjectiles(frame);
  systems.updateWaves(frame);
  systems.resolveBaseDefeat();
  systems.applyDamage();
  systems.requestBaseDefeat();
  systems.foldStats();
};
