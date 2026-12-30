import { useQueryFirst, useTrait } from "koota/react";

import { EnemyState, IsBoss } from "../../game/ecs/traits/enemy";
import { EnemyPhase } from "../../game/ecs/traits/phase";

export type BossInfo = {
  name: string;
  health: number;
  maxHealth: number;
  /** `nextTransitionAt` is the pause-adjusted flip timestamp (`-1` before the
   *  Phase System's first pass baselines it). */
  phase?: {
    isPhased: boolean;
    nextTransitionAt: number;
  };
};

/**
 * The first live `IsBoss` entity (`null` when none). Reads `EnemyState`
 * directly, so the bar tracks health without re-rendering the scene.
 */
export const useBossInfo = (): BossInfo | null => {
  const boss = useQueryFirst(IsBoss);
  const state = useTrait(boss, EnemyState);
  const phase = useTrait(boss, EnemyPhase);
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
  };
};
