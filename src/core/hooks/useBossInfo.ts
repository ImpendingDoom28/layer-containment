import { useQueryFirst, useTrait } from "koota/react";

import { EnemyState, IsBoss } from "../ecs/traits/enemy";
import { EnemyPhase } from "../ecs/traits/phase";
import {
  SpeedRamp,
  getSpeedRampMultiplier,
} from "../ecs/traits/speedRamp";

export type BossInfo = {
  name: string;
  health: number;
  maxHealth: number;
  /**
   * Present while the boss carries the Phantom phase behavior (`EnemyPhase`).
   * `isPhased` is the live invulnerability flag (the bar shows the phased
   * state + the countdown to the next flip); `nextTransitionAt` is the
   * pause-adjusted simulation timestamp of that flip (`-1` before the Phase
   * System's first pass has baselined it).
   */
  phase?: {
    isPhased: boolean;
    nextTransitionAt: number;
  };
  /**
   * Present while the boss carries the speed-ramp behavior (`SpeedRamp`).
   * `steps` is the current tier (each covered section of path permanently
   * raised the boss's speed) and `multiplier` the speed factor the boss now
   * runs at — permanently, for the rest of the round. The trait updates only
   * when a new step fires, so `useTrait` re-renders only on tier changes.
   */
  speedRamp?: {
    steps: number;
    multiplier: number;
  };
};

/**
 * The active level boss: the first live entity carrying `IsBoss` (at most one
 * exists at a time — the boss bar shows it while it is on the field and hides
 * it once it dies). `null` when no boss is present. Reads the `EnemyState`
 * directly, so the bar's health tracks the boss without re-rendering the
 * scene.
 */
export const useBossInfo = (): BossInfo | null => {
  const boss = useQueryFirst(IsBoss);
  const state = useTrait(boss, EnemyState);
  const phase = useTrait(boss, EnemyPhase);
  const speedRamp = useTrait(boss, SpeedRamp);
  if (!boss || !state) return null;
  return {
    name: state.name,
    health: state.health,
    maxHealth: state.maxHealth,
    ...(phase
      ? {
          phase: {
            isPhased: phase.isPhased,
            nextTransitionAt: phase.nextTransitionAt,
          },
        }
      : {}),
    ...(speedRamp
      ? {
          speedRamp: {
            steps: speedRamp.steps,
            multiplier: getSpeedRampMultiplier(
              speedRamp.config,
              speedRamp.steps
            ),
          },
        }
      : {}),
  };
};
