import type { EnemyType } from "./game";

/** Live counters quests are built from. `leaks` is a cap (fails once exceeded);
 * `victory`/`runOver` are boolean flags; everything else is an accumulator. A
 * `deferred` quest is settled only at the end of the run. */
export type QuestCounters = {
  leaks: number;
  victory: boolean;
  runOver: boolean;
  wavesStarted: number;
  towersPlaced: number;
  towersSold: number;
  kills: number;
  killsByType: Partial<Record<EnemyType, number>>;
  totalGoldEarned: number;
};

export type QuestCountersSpec = {
  leaks?: number;
  victory?: boolean;
  wavesStarted?: number;
  towersPlaced?: number;
  towersSold?: number;
  kills?: number;
  killsByType?: Partial<Record<EnemyType, number>>;
  totalGoldEarned?: number;
};

/** A declarative quest. `labelKey` is an i18n key; `counters` combines live
 * counters into one objective; `additional` marks a side quest. */
export type QuestConfig = {
  id: string;
  /** True for a side quest. */
  additional?: boolean;
  labelKey: string;
  labelParams?: Record<string, string | number>;
  counters: QuestCountersSpec;
  /** Settled only at the end of the run; completes only on a win with the
   * condition holding, fails when broken or the run is lost. */
  deferred?: boolean;
};

/** Progress of one quest against the level's live counters. */
export type QuestProgress = {
  current: number;
  target: number;
  complete: boolean;
  /** True once the objective can no longer be met; mutually exclusive with
   * `complete`. */
  failed: boolean;
};
