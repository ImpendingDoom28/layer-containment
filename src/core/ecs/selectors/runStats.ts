import type { World } from "koota";

import type { EnemyType, EnemyUpgradeId, TowerType } from "../../types/game";
import { IsRun, UpgradeStack } from "../traits/gameRun";
import {
  DamageByTowerType,
  KillsByTowerType,
  IsStats,
  MoneyEarned,
  SpendByTowerType,
} from "../traits/stats";

export type RunStatsSnapshot = {
  totalEarned: number;
  /** Total kills across every tower type. */
  totalKills: number;
  damageByTowerType: Partial<Record<TowerType, number>>;
  spendByTowerType: Partial<Record<TowerType, number>>;
  killsByTowerType: Partial<Record<TowerType, Partial<Record<EnemyType, number>>>>;
  /** The enemy upgrades picked during the run, in pick order. */
  upgradeStack: EnemyUpgradeId[];
};

const createEmptyRunStats = (): RunStatsSnapshot => ({
  totalEarned: 0,
  totalKills: 0,
  damageByTowerType: {},
  spendByTowerType: {},
  killsByTowerType: {},
  upgradeStack: [],
});

/** Pure snapshot of the current run's stats; returns an empty snapshot when
 * no run is active. */
export const getRunStats = (world: World): RunStatsSnapshot => {
  const statsEntity = world.queryFirst(IsStats);
  if (!statsEntity) return createEmptyRunStats();

  const earned = statsEntity.get(MoneyEarned);
  const damage = statsEntity.get(DamageByTowerType);
  const spend = statsEntity.get(SpendByTowerType);
  const kills = statsEntity.get(KillsByTowerType);

  // Derived from the per-tower-type kill breakdown (sums to the run total).
  let totalKills = 0;
  for (const byEnemy of Object.values(kills ?? {})) {
    for (const count of Object.values(byEnemy ?? {})) {
      totalKills += count;
    }
  }

  return {
    totalEarned: earned?.total ?? 0,
    totalKills,
    damageByTowerType: { ...damage },
    spendByTowerType: { ...spend },
    killsByTowerType: Object.fromEntries(
      Object.entries(kills ?? {}).map(([tower, byEnemy]) => [
        tower,
        { ...byEnemy },
      ])
    ) as RunStatsSnapshot["killsByTowerType"],
    upgradeStack: [...(world.queryFirst(IsRun)?.get(UpgradeStack) ?? [])],
  };
};
