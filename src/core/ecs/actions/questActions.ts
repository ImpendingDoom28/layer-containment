import { createActions } from "koota";

import {
  IsQuests,
  QuestCounters,
  createEmptyQuestCounters,
} from "../traits/quest";

/**
 * Owns the per-run quest entity (the live `QuestCounters`): spawns a fresh one
 * on run start and destroys it on run end. The quest's *configs* live on the
 * `IsLevel` entity (static level data, like the boss and the wave plan) — only
 * the run's accumulated counters live here. Mirrors the `IsStats` / `IsRun`
 * per-run lifecycle.
 */
export const questActions = createActions((world) => ({
  startRunQuests: (): void => {
    for (const entity of world.query(IsQuests)) {
      entity.destroy();
    }
    world.spawn(IsQuests, QuestCounters(createEmptyQuestCounters()));
  },

  endRunQuests: (): void => {
    for (const entity of world.query(IsQuests)) {
      entity.destroy();
    }
  },
}));
