import { useQueryFirst, useTrait } from "koota/react";

import { IsLevel } from "../ecs/traits/level";
import {
  IsQuests,
  LevelQuests,
  QuestCounters,
  createEmptyQuestCounters,
} from "../ecs/traits/quest";
import type {
  QuestConfig,
  QuestCounters as QuestCountersData,
} from "../types/quests";

const EMPTY_COUNTERS = createEmptyQuestCounters();

export type QuestsSnapshot = {
  /** The level's declarative quest definitions (static level data). */
  quests: QuestConfig[];
  /**
   * The run's live counters, folded each frame by the quest system. Empty
   * (not `null`) when no run is active, so the view treats the menu and a
   * live run uniformly — the per-run `IsQuests` entity is gone, but the
   * level's configs (and its quests) may still be on the `IsLevel` entity.
   */
  counters: QuestCountersData;
};

/**
 * Reads the level's quest configs (on the `IsLevel` entity) and the run's
 * live counters (on the per-run `IsQuests` entity) for the HUD. Re-renders
 * when the quest system folds a new counters value (`useTrait` tracks the
 * koota change signal).
 */
export const useQuests = (): QuestsSnapshot => {
  const level = useQueryFirst(IsLevel);
  const quests = useTrait(level, LevelQuests) ?? [];
  const questEntity = useQueryFirst(IsQuests);
  const counters = useTrait(questEntity, QuestCounters) ?? EMPTY_COUNTERS;
  return { quests, counters };
};
