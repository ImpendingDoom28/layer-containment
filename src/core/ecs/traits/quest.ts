import { trait } from "koota";

import type {
  QuestConfig,
  QuestCounters as QuestCountersData,
} from "../../types/quests";

/**
 * The live counters a quest is built from (the `QuestCounters` type), folded
 * each frame by the quest system from the run's event receipts. AoS so the
 * system can fold by `set()`-ting a fresh object (which signals the change
 * and drives the HUD re-render via `useTrait`). The type name is aliased on
 * import: the trait below is also called `QuestCounters`.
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

/**
 * The level's declarative quest definitions (main + side objectives), stamped
 * on the `IsLevel` entity as static level data (like the boss and the wave
 * plan) — the level JSON is the single source of truth. AoS because it is an
 * array of objects (SoA traits hold primitives only).
 */
export const LevelQuests = trait((): QuestConfig[] => []);

/**
 * Tags the per-run quest entity (spawned on run start, destroyed on end) that
 * holds the live quest counters. The configs live on the level (static); only
 * the run's accumulated counters live here — the same per-run shape as the
 * stats (`IsStats`) and run (`IsRun`) entities.
 */
export const IsQuests = trait();

/** The per-run live quest counters (a fresh `QuestCounters` value each fold). */
export const QuestCounters = trait((): QuestCountersData =>
  createEmptyQuestCounters()
);

/**
 * The run's accumulated tower-sale refund gold (SoA). `totalGoldEarned`
 * counts the run's gold income the way the old quest store did — kill
 * rewards *plus* sale refunds — but the stats' `MoneyEarned` tracks kills
 * only, so the sale refunds are folded here from the one-shot
 * `towerSoldReceipt`s (the sink destroys them each frame, so the total is
 * accumulated on the run and outlives the receipts).
 */
export const QuestSaleGold = trait({ total: 0 });
