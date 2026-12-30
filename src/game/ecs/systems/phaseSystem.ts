import type { World } from "koota";

import { EnemyState } from "../traits/enemy";
import { EnemyPhase } from "../traits/phase";

/**
 * Must run before the movement and fire/damage passes. A large dt (tab hidden and
 * resumed) lands on the correct window in O(1): whole cycles are skipped at once and
 * at most one further flip is applied. The cycle always starts solid at spawn.
 */
export const runPhaseSystem = (world: World, effectiveTime: number): void => {
  world
    .query(EnemyState, EnemyPhase)
    .updateEach(([state, phase]) => {
      const config = state.phase;
      if (!config) return;

      if (phase.nextTransitionAt < 0) {
        // The first transition is `solidSeconds` after spawn.
        phase.nextTransitionAt = effectiveTime + config.solidSeconds;
        return;
      }

      // Still inside the current window.
      if (effectiveTime < phase.nextTransitionAt) return;

      const solidSeconds = config.solidSeconds;
      const phaseSeconds = config.phaseSeconds;
      const cycleSeconds = solidSeconds + phaseSeconds;
      // A window's length depends on the state that fills it.
      const windowSeconds = (isPhased: boolean): number =>
        isPhased ? phaseSeconds : solidSeconds;

      // The window starting at `nextTransitionAt` is the flip out of the current state.
      let curTime = phase.nextTransitionAt;
      let curState = !phase.isPhased;
      let remaining = effectiveTime - curTime;

      // Whole cycles leave the state unchanged: skip them at once.
      const fullCycles = Math.floor(remaining / cycleSeconds);
      curTime += fullCycles * cycleSeconds;
      remaining -= fullCycles * cycleSeconds;

      // The leftover crosses at most one more window boundary.
      if (remaining >= windowSeconds(curState)) {
        curTime += windowSeconds(curState);
        curState = !curState;
      }
      // Float-precision guard: a count rounded down by one ulp leaves a reached deadline.
      if (curTime + windowSeconds(curState) <= effectiveTime) {
        curTime += windowSeconds(curState);
        curState = !curState;
      }

      // `curState` is the state at `effectiveTime`.
      phase.isPhased = curState;
      phase.nextTransitionAt = curTime + windowSeconds(curState);
    });
};
