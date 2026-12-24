import { createActions } from "koota";

import {
  IsQuests,
  QuestCounters,
  QuestSaleGold,
  createEmptyQuestCounters,
} from "../traits/quest";

/**
 * Owns the per-run quest entity (the live `QuestCounters`); the configs live
 * on the `IsLevel` entity.
 */
export const questActions = createActions((world) => ({
  startRunQuests: (): void => {
    for (const entity of world.query(IsQuests)) {
      entity.destroy();
    }
    world.spawn(
      IsQuests,
      QuestCounters(createEmptyQuestCounters()),
      QuestSaleGold()
    );
  },

  endRunQuests: (): void => {
    for (const entity of world.query(IsQuests)) {
      entity.destroy();
    }
  },
}));
