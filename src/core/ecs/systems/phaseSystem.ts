import type { World } from "koota";

import { EnemyState } from "../traits/enemy";
import { EnemyPhase } from "../traits/phase";

/**
 * Toggles the Phantom's solid/phase cycle on the simulation clock.
 *
 * Runs in the gameplay-resolvable group, before the movement system (whose
 * phase speed multiplier reads the toggled state) and before the tower fire /
 * damage pass (which drops hits while the enemy is phased).
 *
 * The cycle is a run of alternating windows — a `solidSeconds` window (vulnerable)
 * then a `phaseSeconds` window (invulnerable) — repeating every
 * `solidSeconds + phaseSeconds`. `nextTransitionAt` is the end of the current
 * window (the time of the next flip); `isPhased` is the state that holds up to
 * it. The first pass on a freshly spawned enemy only establishes the baseline
 * (`nextTransitionAt === -1`): it stamps `spawnTime + solidSeconds` without
 * flipping, so the cycle always starts solid at spawn.
 *
 * A frame that reaches or crosses the window end advances by whole windows.
 * Whole cycles (two flips) leave the state unchanged, so they are skipped at
 * once and at most one further flip is applied — a large dt (tab hidden and
 * resumed) therefore lands on the correct window in O(1) instead of re-toggling
 * per window in a loop. `updateEach` persists the in-place mutation of the
 * iterated `EnemyPhase` record (koota re-writes the state object it handed to
 * the callback after it runs), so the toggle needs no intermediate entity list.
 */
export const runPhaseSystem = (world: World, effectiveTime: number): void => {
  world
    .query(EnemyState, EnemyPhase)
    .updateEach(([state, phase]) => {
      const config = state.phase;
      if (!config) return;

      if (phase.nextTransitionAt < 0) {
        // Baseline: the cycle starts solid, so the first transition (to phase)
        // is `solidSeconds` after spawn.
        phase.nextTransitionAt = effectiveTime + config.solidSeconds;
        return;
      }

      // Still inside the current window: nothing to do.
      if (effectiveTime < phase.nextTransitionAt) return;

      const solidSeconds = config.solidSeconds;
      const phaseSeconds = config.phaseSeconds;
      const cycleSeconds = solidSeconds + phaseSeconds;
      // A window's length depends on the state that fills it.
      const windowSeconds = (isPhased: boolean): number =>
        isPhased ? phaseSeconds : solidSeconds;

      // The window that starts at `nextTransitionAt` is the flip out of the
      // current state.
      let curTime = phase.nextTransitionAt;
      let curState = !phase.isPhased;
      let remaining = effectiveTime - curTime;

      // Whole cycles (two flips) leave the state unchanged: skip them at once.
      const fullCycles = Math.floor(remaining / cycleSeconds);
      curTime += fullCycles * cycleSeconds;
      remaining -= fullCycles * cycleSeconds;

      // The leftover is less than one cycle, so it crosses at most one more
      // window boundary: step past the current window if the frame reaches its
      // end (the new state is the flip out of it).
      if (remaining >= windowSeconds(curState)) {
        curTime += windowSeconds(curState);
        curState = !curState;
      }
      // Float-precision guard: a whole-cycle count that rounded down by one
      // ulp (e.g. 32.3 - 7.3 = 24.999999999999996) leaves a reached deadline
      // behind — advance the extra boundary so the stored phase matches the
      // time.
      if (curTime + windowSeconds(curState) <= effectiveTime) {
        curTime += windowSeconds(curState);
        curState = !curState;
      }

      // `curState` is the state at `effectiveTime`; the next flip is one full
      // window after the current window's start.
      phase.isPhased = curState;
      phase.nextTransitionAt = curTime + windowSeconds(curState);
    });
};
