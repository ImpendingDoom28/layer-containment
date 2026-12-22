import type { EnemyType } from "../types/game";
import type {
  QuestConfig,
  QuestCounters,
  QuestProgress,
} from "../types/quests";

/** Counters a quest accumulates toward a target (vs `leaks`, a cap, and
 * `victory`, a flag). */
type QuestAccumulatorKey =
  | "wavesStarted"
  | "towersPlaced"
  | "towersSold"
  | "kills"
  | "totalGoldEarned"
  | "killsByType";

const ACCUMULATOR_KEYS: readonly QuestAccumulatorKey[] = [
  "wavesStarted",
  "towersPlaced",
  "towersSold",
  "kills",
  "totalGoldEarned",
  "killsByType",
];

const fail = (progress: Omit<QuestProgress, "failed">): QuestProgress => ({
  ...progress,
  failed: true,
});

/** A quest that holds a condition instead of reaching one. `broken` is
 * terminal — the quest fails immediately regardless of `deferred`. */
const holdQuest = (
  quest: QuestConfig,
  counters: QuestCounters
): {
  held: boolean;
  broken: boolean;
  progress: Omit<QuestProgress, "failed">;
} => {
  const maxLeaks = quest.counters.leaks ?? 0;
  const current = Math.max(0, maxLeaks - counters.leaks);
  return {
    held: counters.leaks <= maxLeaks,
    broken: counters.leaks > maxLeaks,
    progress: { current, target: maxLeaks, complete: false },
  };
};

export const getQuestProgress = (
  quest: QuestConfig,
  counters: QuestCounters
): QuestProgress => {
  const spec = quest.counters;

  if (spec.victory === true) {
    // The victory quest is never deferred: it completes on the win.
    if (counters.victory) {
      return { current: 1, target: 1, complete: true, failed: false };
    }
    return counters.runOver
      ? fail({ current: 0, target: 1, complete: false })
      : { current: 0, target: 1, complete: false, failed: false };
  }

  if (spec.leaks !== undefined) {
    const { held, broken, progress } = holdQuest(quest, counters);
    // A broken cap is terminal.
    if (broken) {
      return fail(progress);
    }
    // A deferred cap is settled only at the end of the run.
    if (quest.deferred) {
      if (counters.victory) return { ...progress, complete: held, failed: false };
      return counters.runOver
        ? fail(progress)
        : { ...progress, complete: false, failed: false };
    }
    return { ...progress, complete: held, failed: false };
  }

  const key = ACCUMULATOR_KEYS.find((candidate) => spec[candidate] !== undefined);
  if (!key) {
    return { current: 0, target: 0, complete: false, failed: false };
  }

  let current: number;
  let target: number;
  if (key === "killsByType") {
    const byType = spec.killsByType;
    const entry = byType
      ? (Object.entries(byType)[0] as [EnemyType, number] | undefined)
      : undefined;
    if (!entry) {
      return { current: 0, target: 0, complete: false, failed: false };
    }
    const [type, t] = entry;
    current = Math.min(t, counters.killsByType[type] ?? 0);
    target = t;
  } else {
    target = spec[key] as number;
    current = Math.min(target, counters[key]);
  }
  const complete = current >= target;
  const progress = { current, target, complete };

  // A deferred accumulator is achieved only at the end of the run.
  if (quest.deferred) {
    if (counters.victory) return { ...progress, failed: false };
    const open: Omit<QuestProgress, "failed"> = { current, target, complete: false };
    return counters.runOver ? fail(open) : { ...open, failed: false };
  }

  return counters.runOver && !complete
    ? fail(progress)
    : { ...progress, failed: false };
};

export const getQuestsProgress = (
  quests: QuestConfig[],
  counters: QuestCounters
): Map<string, QuestProgress> => {
  return new Map(quests.map((quest) => [quest.id, getQuestProgress(quest, counters)]));
};
