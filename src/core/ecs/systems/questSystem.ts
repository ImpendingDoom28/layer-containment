import type { World } from "koota";

import type { EnemyType } from "../../types/game";
import {
  enemyReachedEndReceipt,
  gameOverReceipt,
  gameWonReceipt,
  towerPlacedReceipt,
  towerSoldReceipt,
  waveStartedReceipt,
} from "../traits/event";
import { KillsByTowerType, MoneyEarned, IsStats } from "../traits/stats";
import { IsQuests, QuestCounters } from "../traits/quest";

/**
 * Folds the run's quest counters onto the `IsQuests` entity each frame — the
 * "quests become a system like stats" move. The accumulator counters that the
 * stats entity already tracks (kills, kills-by-type, and the run's earned
 * gold) are *derived* from `IsStats`, not folded again: `runStatsSystem` runs
 * earlier in the pipeline, so same-frame kills are visible here and nothing is
 * double-counted. The discrete counters (leaks, waves started, towers
 * placed/sold, and the win / loss flags) are counted from the event receipts
 * the sim raises this frame — the same receipts the event sink emits to the
 * bus (read here, destroyed there).
 */
export const runQuestSystem = (world: World): void => {
  const questEntity = world.queryFirst(IsQuests);
  if (!questEntity) return;
  const counters = questEntity.get(QuestCounters);
  if (!counters) return;

  // Derive the per-enemy-type kills from the stats' per-tower-type breakdown
  // (last-hit attribution, summed across tower types).
  const killsByType: Partial<Record<EnemyType, number>> = {};
  let kills = 0;
  const killsByTowerType = world.queryFirst(IsStats)?.get(KillsByTowerType);
  if (killsByTowerType) {
    for (const byEnemy of Object.values(killsByTowerType)) {
      for (const [type, count] of Object.entries(byEnemy ?? {})) {
        killsByType[type as EnemyType] =
          (killsByType[type as EnemyType] ?? 0) + count;
        kills += count;
      }
    }
  }
  const moneyEarned = world.queryFirst(IsStats)?.get(MoneyEarned);

  // Count this frame's discrete events from the raised receipts (each is
  // one-shot: the sink destroys it at the end of the frame, so it is seen here
  // exactly once).
  const leaks = world.query(enemyReachedEndReceipt).length;
  const wavesStarted = world.query(waveStartedReceipt).length;
  const towersPlaced = world.query(towerPlacedReceipt).length;
  const towersSold = world.query(towerSoldReceipt).length;
  const won = world.query(gameWonReceipt).length > 0;
  const lost = world.query(gameOverReceipt).length > 0;

  questEntity.set(QuestCounters, {
    leaks: counters.leaks + leaks,
    victory: counters.victory || won,
    runOver: counters.runOver || lost,
    wavesStarted: counters.wavesStarted + wavesStarted,
    towersPlaced: counters.towersPlaced + towersPlaced,
    towersSold: counters.towersSold + towersSold,
    kills,
    killsByType,
    totalGoldEarned: moneyEarned?.total ?? 0,
  });
};
