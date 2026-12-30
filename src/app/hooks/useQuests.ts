import { useQueryFirst, useTrait } from "koota/react";

import { IsLevel } from "../../game/ecs/traits/level";
import {
  IsQuests,
  LevelQuests,
  QuestCounters,
  createEmptyQuestCounters,
} from "../../game/ecs/traits/quest";
import type {
  QuestConfig,
  QuestCounters as QuestCountersData,
} from "../../game/types/quests";

const EMPTY_COUNTERS = createEmptyQuestCounters();

export type QuestsSnapshot = {
  /** The level's declarative quest definitions (static level data). */
  quests: QuestConfig[];
  /** The run's live counters. Empty (not `null`) when no run is active. */
  counters: QuestCountersData;
};

// Reads the level's quest configs and the run's live counters for the HUD.
export const useQuests = (): QuestsSnapshot => {
  const level = useQueryFirst(IsLevel);
  const quests = useTrait(level, LevelQuests) ?? [];
  const questEntity = useQueryFirst(IsQuests);
  const counters = useTrait(questEntity, QuestCounters) ?? EMPTY_COUNTERS;
  return { quests, counters };
};
