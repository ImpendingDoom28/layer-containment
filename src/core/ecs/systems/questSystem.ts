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
import { IsQuests, QuestCounters, QuestSaleGold } from "../traits/quest";

/**
 * Folds the run's quest counters onto the `IsQuests` entity each frame — the
 * "quests become a system like stats" move. The accumulator counters that the
 * stats entity already tracks (kills, kills-by-type) are *derived* from
 * `IsStats`, not folded again: `runStatsSystem` runs earlier in the pipeline,
 * so same-frame kills are visible here and nothing is double-counted. The
 * discrete counters (leaks, waves started, towers placed/sold, and the win /
 * loss flags) are counted from the event receipts the sim raises this frame —
 * the same receipts the event sink emits to the bus (read here, destroyed
 * there).
 *
 * `totalGoldEarned` is the run's gold income: the kill rewards the stats
 * entity tracks (`MoneyEarned`, kill-only) plus the tower-sale refunds the
 * stats do *not* track (`MoneyEarned` reflects kills only). The old
 * `useQuestStore` summed the `MONEY_EARNED` bus event, which `addMoney` raised
 * for both kills *and* sales, so the gold quest counter included sale refunds.
 * Sale receipts are one-shot (destroyed by the sink each frame), so the
 * refund total is accumulated on the run in `QuestSaleGold` and added on top
 * of the kill total — no double counting (the two sources are disjoint).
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
  let towersSold = 0;
  let saleGold = 0;
  for (const entity of world.query(towerSoldReceipt)) {
    towersSold += 1;
    saleGold += entity.get(towerSoldReceipt)?.sellPrice ?? 0;
  }
  const won = world.query(gameWonReceipt).length > 0;
  const lost = world.query(gameOverReceipt).length > 0;

  // Accumulate the run's sale refunds on the quest entity (the receipts are
  // destroyed by the sink each frame, so the total must outlive them).
  const saleGoldSoFar = questEntity.get(QuestSaleGold)?.total ?? 0;
  if (saleGold > 0) {
    questEntity.set(QuestSaleGold, { total: saleGoldSoFar + saleGold });
  }

  const next = {
    leaks: counters.leaks + leaks,
    victory: counters.victory || won,
    runOver: counters.runOver || lost,
    wavesStarted: counters.wavesStarted + wavesStarted,
    towersPlaced: counters.towersPlaced + towersPlaced,
    towersSold: counters.towersSold + towersSold,
    kills,
    killsByType,
    totalGoldEarned: (moneyEarned?.total ?? 0) + (saleGoldSoFar + saleGold),
  };
  // Koota notifies `useTrait` subscribers on every store write, so an
  // unchanged counter would re-render the HUD quest consumers on every idle
  // and paused tick. Only publish when something actually changed.
  if (
    next.leaks !== counters.leaks ||
    next.victory !== counters.victory ||
    next.runOver !== counters.runOver ||
    next.wavesStarted !== counters.wavesStarted ||
    next.towersPlaced !== counters.towersPlaced ||
    next.towersSold !== counters.towersSold ||
    next.kills !== counters.kills ||
    next.totalGoldEarned !== counters.totalGoldEarned ||
    !sameKillsByType(next.killsByType, counters.killsByType)
  ) {
    questEntity.set(QuestCounters, next);
  }
};

const sameKillsByType = (
  a: Partial<Record<EnemyType, number>>,
  b: Partial<Record<EnemyType, number>>
): boolean => {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a[key as EnemyType] === b[key as EnemyType]);
};
