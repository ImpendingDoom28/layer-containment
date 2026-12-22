import { trait } from "koota";

import type {
  QuestConfig,
  QuestCounters as QuestCountersData,
} from "../../types/quests";

/**
 * The live counters folded each frame from the run's event receipts. AoS so the
 * system folds by `set()`-ting a fresh object, which drives the HUD re-render via
 * `useTrait`. The type name is aliased on import.
 */
export const createEmptyQuestCounters = (): QuestCountersData => ({
  leaks: 0,
  victory: false,
  runOver: false,
  wavesStarted: 0,
  towersPlaced: 0,
  towersSold: 0,
  kills: 0,
  killsByType: {},
  totalGoldEarned: 0,
});

/** The level's declarative quest definitions, stamped on the `IsLevel` entity. */
export const LevelQuests = trait((): QuestConfig[] => []);

/** Tags the per-run quest entity; the configs live on the level, the counters here. */
export const IsQuests = trait();

/** The per-run live quest counters. */
export const QuestCounters = trait((): QuestCountersData =>
  createEmptyQuestCounters()
);

/**
 * The run's accumulated tower-sale refund gold. `MoneyEarned` tracks kills only, so
 * refunds are folded here from the one-shot `towerSoldReceipt`s, which the sink
 * destroys each frame.
 */
export const QuestSaleGold = trait({ total: 0 });
