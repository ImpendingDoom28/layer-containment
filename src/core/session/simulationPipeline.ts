import type { SimulationFrame } from "./types";

export type SimulationPipelineSystems = {
  applySlow: (simulationTimeSeconds: number) => void;
  applyPhase: (simulationTimeSeconds: number) => void;
  applyEffects: () => void;
  settleEnemyDeaths: (simulationTimeSeconds: number) => void;
  splitEnemies: () => void;
  pathSwap: (simulationTimeSeconds: number) => void;
  /**
   * Advances the speed-ramp tiers (the permanent speed the movement pass
   * then applies on the same frame). Runs just before `moveEnemies`, like
   * `pathSwap`, so a step fired this frame already speeds the enemy up on
   * this frame's movement.
   */
  speedRamp: () => void;
  moveEnemies: (frame: SimulationFrame) => void;
  /**
   * Ticks the regenerating enemies' health on the simulation clock. Runs in
   * the gameplay-resolvable group, before `moveEnemies` (the regen tick is a
   * cold `EnemyState` write that stays off the movement pass's hot path) and
   * before the tower fire / damage pass (a healed enemy must not be hit below
   * the health it just recovered).
   */
  regenEnemies: (simulationTimeSeconds: number) => void;
  healEnemies: (simulationTimeSeconds: number) => void;
  /**
   * Projects the Corrupters' fields onto the tower set (adds/removes
   * `IsDisabled`). Runs after movement, so fields track the corrupters'
   * updated positions, and before tower fire, so a tower entering or leaving
   * a field is gated within the same frame.
   */
  corrupterAura: () => void;
  fireTowers: (frame: SimulationFrame) => void;
  updateProjectiles: (frame: SimulationFrame) => void;
  applyDamage: () => void;
  requestBaseDefeat: () => void;
  resolveBaseDefeat: () => void;
  updateWaves: (frame: SimulationFrame) => void;
  /**
   * Folds the `moneyChangedRequest` receipts onto the run entity's `Money`
   * balance and raises the view-side bus events. Runs after the systems that
   * raise money receipts (combat, waves) so same-frame changes settle in the
   * frame they happened.
   */
  foldMoney: () => void;
  /**
   * Resolves the wave system's `requestWin` on the IsRun entity. Runs in the
   * same pass, right after `updateWaves`: the request is raised by the wave
   * system and the win must land on the very tick the completion budget
   * elapses (unlike base defeat, which is raised late in the pass and
   * resolved on the next).
   */
  resolveWin: () => void;
  foldStats: () => void;
  /**
   * Folds the per-run quest counters (derived kills/gold from the just-folded
   * `IsStats`, plus this frame's discrete receipts). Runs after `foldStats`
   * so same-frame kills are visible to quests, and before `eventSink` so the
   * receipts it counts are still alive (the sink destroys them).
   */
  foldQuests: () => void;
  /**
   * Drains the event receipts raised by this frame's systems onto the event
   * bus (the sim's single view output). Runs last, after `foldQuests`, so
   * same-frame kills, damage, and win/loss reach the bus in the frame they
   * happened.
   */
  eventSink: () => void;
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
    systems.regenEnemies(frame.simulationTimeSeconds);
    systems.healEnemies(frame.simulationTimeSeconds);
  }
  systems.applyEffects();
  systems.settleEnemyDeaths(frame.simulationTimeSeconds);
  systems.splitEnemies();
  systems.pathSwap(frame.simulationTimeSeconds);
  systems.speedRamp();
  systems.moveEnemies(frame);
  // The aura tags track the corrupters' positions, so they reconcile on every
  // moved frame — including the ~0.2s movement ease after a pause, when
  // `canResolveGameplay` is already false but the field's boundary is still
  // sweeping. Tower fire stays gated on the gameplay flag.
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
