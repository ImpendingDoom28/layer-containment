import type { RunStatsSnapshot } from "../../core/ecs/selectors/runStats";
import type { TowerType } from "../../core/types/game";

// Shared stat-formatting helpers for the win screen and the run-details panel.

// Trim large damage totals so the stats table stays readable.
export const formatDamage = (damage: number): string => {
  if (damage < 1000) return String(Math.round(damage));
  if (damage < 10000) return `${(damage / 1000).toFixed(1)}k`;
  return `${Math.round(damage / 1000)}k`;
};

const totalKillsByTower = (
  stats: RunStatsSnapshot,
  towerType: TowerType
): number =>
  Object.values(stats.killsByTowerType[towerType] ?? {}).reduce(
    (sum, count) => sum + count,
    0
  );

/** Total kills a tower type racked up across every enemy type. */
export const getTowerKills = (
  stats: RunStatsSnapshot,
  towerType: TowerType
): number => totalKillsByTower(stats, towerType);