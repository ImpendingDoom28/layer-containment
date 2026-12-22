import { createActions, type World } from "koota";

import type { TowerType } from "../../types/game";
import {
  DamageByTowerType,
  KillsByTowerType,
  IsStats,
  MoneyEarned,
  RunEnded,
  SpendByTowerType,
  damageDealtRequest,
  moneyEarnedRequest,
  moneySpentRequest,
} from "../traits/stats";

// Destroys any still-pending stats receipt entities.
export const sweepStatsReceipts = (world: World): void => {
  for (const entity of world.query(damageDealtRequest)) {
    if (entity.isAlive()) entity.destroy();
  }
  for (const entity of world.query(moneyEarnedRequest)) {
    if (entity.isAlive()) entity.destroy();
  }
  for (const entity of world.query(moneySpentRequest)) {
    if (entity.isAlive()) entity.destroy();
  }
};

// Owns the per-run stats entity.
export const statsActions = createActions((world) => ({
  startRunStats: (): void => {
    // Sweep receipts left over from the previous run.
    sweepStatsReceipts(world);
    const existing = world.queryFirst(IsStats);
    if (existing) {
      existing.destroy();
    }
    world.spawn(
      IsStats,
      DamageByTowerType(),
      SpendByTowerType(),
      MoneyEarned({ total: 0 }),
      KillsByTowerType()
    );
  },

  endRunStats: (): void => {
    // Destroy the stats entity plus any still-pending receipts.
    for (const entity of world.query(IsStats)) {
      entity.destroy();
    }
    sweepStatsReceipts(world);
  },

  /** Raises a purchase receipt; a no-op when no run is being tracked. */
  recordTowerPurchase: (towerType: TowerType, amount: number): void => {
    if (!world.queryFirst(IsStats)) return;
    world.spawn(moneySpentRequest({ towerType, amount }));
  },

  // Tags the stats entity so the stats system can flush receipts raised in the
  // same frame as the end-state transition.
  markRunEnded: (): void => {
    const statsEntity = world.queryFirst(IsStats);
    if (!statsEntity) return;
    statsEntity.add(RunEnded);
  },
}));
