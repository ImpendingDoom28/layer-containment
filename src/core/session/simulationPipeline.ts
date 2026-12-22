import type { SimulationFrame } from "./types";

export type SimulationPipelineSystems = {
  applySlow: (simulationTimeSeconds: number) => void;
  applyPhase: (simulationTimeSeconds: number) => void;
  applyEffects: () => void;
  settleEnemyDeaths: (simulationTimeSeconds: number) => void;
  splitEnemies: () => void;
  pathSwap: (simulationTimeSeconds: number) => void;
  /** Runs just before `moveEnemies`, so a step fired this frame already
   * speeds the enemy up on this frame's movement. */
  speedRamp: () => void;
  moveEnemies: (frame: SimulationFrame) => void;
  /** Runs before the tower fire / damage pass (a healed enemy must not be hit
   * below the health it just recovered). */
  regenEnemies: (simulationTimeSeconds: number) => void;
  healEnemies: (simulationTimeSeconds: number) => void;
  /** Runs after movement (fields track updated positions) and before tower
   * fire (a tower entering or leaving a field is gated within the same frame). */
  corrupterAura: () => void;
  fireTowers: (frame: SimulationFrame) => void;
  updateProjectiles: (frame: SimulationFrame) => void;
  applyDamage: () => void;
  requestBaseDefeat: () => void;
  resolveBaseDefeat: () => void;
  updateWaves: (frame: SimulationFrame) => void;
  /** Runs after the systems that raise money receipts so same-frame changes
   * settle in the frame they happened. */
  foldMoney: () => void;
  /** Runs right after `updateWaves`: the win must land on the very tick the
   * completion budget elapses (unlike base defeat, resolved on the next). */
  resolveWin: () => void;
  foldStats: () => void;
  /** Runs after `foldStats` (same-frame kills are visible to quests) and
   * before `eventSink` (the sink destroys the receipts it counts). */
  foldQuests: () => void;
  /** Runs last, after `foldQuests`, so same-frame kills, damage, and win/loss
   * reach the bus in the frame they happened. */
  eventSink: () => void;
};

export const runSimulationPipeline = (
  frame: SimulationFrame,
  systems: SimulationPipelineSystems
): void => {
  if (frame.canResolveGameplay) {
    systems.applySlow(frame.simulationTimeSeconds);
    // Runs before movement so the frame's movement uses the fresh speed.
    systems.applyPhase(frame.simulationTimeSeconds);
    systems.regenEnemies(frame.simulationTimeSeconds);
    systems.healEnemies(frame.simulationTimeSeconds);
  }
  systems.applyEffects();
  systems.settleEnemyDeaths(frame.simulationTimeSeconds);
  systems.splitEnemies();
  systems.pathSwap(frame.simulationTimeSeconds);
  systems.speedRamp();
  systems.moveEnemies(frame);
  // The aura tags reconcile on every moved frame — including the ~0.2s
  // movement ease after a pause, when `canResolveGameplay` is already false.
  systems.corrupterAura();
  if (frame.canResolveGameplay) {
    systems.fireTowers(frame);
  }
  systems.updateProjectiles(frame);
  systems.updateWaves(frame);
  systems.foldMoney();
  systems.resolveWin();
  systems.resolveBaseDefeat();
  systems.applyDamage();
  systems.requestBaseDefeat();
  systems.foldStats();
  systems.foldQuests();
  systems.eventSink();
};
