import type {
  BossConfig,
  EnemyUpgradeConfig,
  EnemyUpgradeId,
  HitFlashConfig,
  SpeedRampConfig,
  WaveConfig,
  WaveEnemyGroup,
} from "../core/types/game";
import { bossHealthForWave, isBossWave } from "./bossHp";
import {
  countUpgradePicks,
  getTieredUpgradeEffect,
} from "./enemyUpgradeTierEffects";

export const computeWaveTotalEnemies = (wave: Pick<WaveConfig, "enemies">) => {
  return wave.enemies.reduce(
    (total, enemyGroup) => total + enemyGroup.count,
    0
  );
};

export const getWaveCountMultiplierForStack = (
  stack: readonly EnemyUpgradeId[],
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null | undefined
): number => {
  if (!enemyUpgrades) return 1;
  const id = "reinforcements" as const;
  const tier = countUpgradePicks(stack, id);
  if (tier === 0) return 1;
  const config = enemyUpgrades[id];
  if (!config) return 1;
  return (
    getTieredUpgradeEffect(config, Math.min(tier, 3) as 1 | 2 | 3)
      .countMultiplier ?? 1
  );
};

/** Scales every group's `count` by the Reinforcements multiplier; always fresh objects. */
export const applyWaveEnemyCountMultiplier = (
  groups: WaveEnemyGroup[],
  multiplier: number
): WaveEnemyGroup[] =>
  groups.map((group) => ({
    ...group,
    count: Math.ceil(group.count * multiplier),
  }));

/**
 * The (capped) groups and total count for a wave. The cap scales with the same
 * multiplier — otherwise the preview would over-show. The spawn loop and the
 * preview both call this.
 */
export const applyEnemyUpgradeCounts = (
  groups: WaveEnemyGroup[],
  stack: readonly EnemyUpgradeId[],
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null | undefined,
  cap: number
): { groups: WaveEnemyGroup[]; total: number } => {
  const m = getWaveCountMultiplierForStack(stack, enemyUpgrades);
  const effectiveCap = m === 1 ? cap : Math.ceil(cap * m);
  let remaining = effectiveCap;
  const out: WaveEnemyGroup[] = [];
  let total = 0;
  for (const g of applyWaveEnemyCountMultiplier(groups, m)) {
    if (remaining <= 0) break;
    const c = Math.min(g.count, remaining);
    if (c <= 0) break;
    out.push({ ...g, count: c });
    total += c;
    remaining -= c;
  }
  return { groups: out, total };
};

/** Each pick shaves `spawnInterval` (the tier value is absolute), floored at 0.1 s. */
export const applyWaveSpawnIntervalReduction = (
  groups: WaveEnemyGroup[],
  stack: readonly EnemyUpgradeId[],
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null | undefined
): WaveEnemyGroup[] => {
  const id = "reinforcements" as const;
  const tier = countUpgradePicks(stack, id);
  if (tier === 0 || !enemyUpgrades) return groups;
  const config = enemyUpgrades[id];
  if (!config) return groups;
  const reduction =
    getTieredUpgradeEffect(config, Math.min(tier, 3) as 1 | 2 | 3)
      .spawnIntervalReduction ?? 0;
  if (reduction <= 0) return groups;
  return groups.map((group) => ({
    ...group,
    spawnInterval: Math.max(0.1, group.spawnInterval - reduction),
  }));
};

export type WaveSpawnQueueItem = {
  type: WaveEnemyGroup["type"];
  delay: number;
  /** Portal (path index) the enemy emerges from. */
  pathIndex?: number;
};

/** Base-stat overrides for a level boss spawn. */
export type BossSpawnStats = {
  name: string;
  health: number;
  speed: number;
  size: number;
  healthLoss: number;
  reward: number;
  pathSwap?: { atProgress: number; targetPathIndex: number }[];
  speedRamp?: SpeedRampConfig;
  /** The boss's own body GLB. */
  model?: { url: string; node: string };
  /** The boss's hit-flash tuning. */
  hitFlash?: HitFlashConfig;
};

export type WaveQueuePlanItem = {
  type: WaveEnemyGroup["type"];
  /** Delay from the wave's first spawn, in seconds. */
  delaySeconds: number;
  /** Portal (path index) the enemy emerges from. */
  pathIndex: number;
  /** The wave's enemy-upgrade stack (a copy). */
  upgrades: EnemyUpgradeId[];
  /** Present when this queue item is the level boss. */
  boss?: BossSpawnStats;
};

/**
 * Expands enemy groups into the full spawn queue (delays in ms). A group with a
 * `pathIndex` spawns only from that portal; one without is spread across all.
 */
export const buildWaveSpawnQueue = (
  groups: WaveEnemyGroup[],
  pathCount = 1,
  random: () => number = Math.random
): WaveSpawnQueueItem[] => {
  const remaining = groups.map((group) => ({ ...group }));
  const totalCount = remaining.reduce((sum, group) => sum + group.count, 0);
  let remainingCount = totalCount;

  // The k-th enemy takes portal `k % pathCount`; matches the preview.
  const emittedPerGroup = groups.map(() => 0);

  const selectWeightedIndex = (): number | null => {
    if (remainingCount === 0) return null;
    const roll = random() * remainingCount;
    let cumulativeWeight = 0;
    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i].count <= 0) continue;
      cumulativeWeight += remaining[i].count;
      if (roll < cumulativeWeight) return i;
    }
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (remaining[i].count > 0) return i;
    }
    return null;
  };

  const queue: WaveSpawnQueueItem[] = [];
  let cumulativeDelay = 0;
  for (let i = 0; i < totalCount; i++) {
    const chosenIndex = selectWeightedIndex();
    if (chosenIndex === null) break;
    const chosen = remaining[chosenIndex];
    const emitted = emittedPerGroup[chosenIndex]++;
    const pathIndex =
      chosen.pathIndex !== undefined
        ? chosen.pathIndex
        : pathCount > 1
          ? emitted % pathCount
          : undefined;
    queue.push({ type: chosen.type, delay: cumulativeDelay, pathIndex });
    cumulativeDelay += chosen.spawnInterval * 1000;
    chosen.count -= 1;
    remainingCount -= 1;
  }
  return queue;
};

/**
 * The full spawn-queue plan for a wave (delays in seconds), boss unshifted to the
 * front. `null` for an out-of-range wave or a missing config.
 */
export const buildWaveQueue = (
  wave: number,
  stack: readonly EnemyUpgradeId[],
  waveConfigs: WaveConfig[],
  totalWaves: number,
  pathCount: number,
  boss: BossConfig | null,
  enemyUpgrades: Record<EnemyUpgradeId, EnemyUpgradeConfig> | null | undefined,
  random: () => number = Math.random
): WaveQueuePlanItem[] | null => {
  if (wave <= 0 || wave > totalWaves) return null;
  const waveConfig = waveConfigs[wave - 1];
  if (!waveConfig) return null;

  // A mutable copy: the store hands out the stack as `readonly`.
  const waveUpgrades = [...stack];
  const availableEnemyTypes = applyEnemyUpgradeCounts(
    applyWaveSpawnIntervalReduction(
      waveConfig.enemies,
      waveUpgrades,
      enemyUpgrades
    ),
    waveUpgrades,
    enemyUpgrades,
    waveConfig.totalEnemies
  ).groups;

  const queue: WaveQueuePlanItem[] = buildWaveSpawnQueue(
    availableEnemyTypes,
    pathCount,
    random
  ).map((item) => ({
    type: item.type,
    delaySeconds: item.delay / 1000,
    pathIndex: item.pathIndex ?? 0,
    upgrades: waveUpgrades,
  }));

  if (boss && isBossWave(boss, wave)) {
    const { baseStats, name, pathSwap, speedRamp, model, hitFlash } = boss;
    // A rule is active only from its `minAppearance`-th (1-based) appearance.
    const appearance = wave / boss.everyNthWave;
    const activePathSwap = pathSwap
      ? pathSwap
          .filter((rule) => (rule.minAppearance ?? 1) <= appearance)
          .map((rule) => ({
            atProgress: rule.atProgress,
            targetPathIndex: rule.targetPathIndex,
          }))
      : undefined;
    queue.unshift({
      type: "tank",
      // The boss always emerges from path 0.
      delaySeconds: 0,
      pathIndex: 0,
      upgrades: waveUpgrades,
      boss: {
        name,
        health: bossHealthForWave(boss, wave),
        speed: baseStats.speed,
        size: baseStats.size,
        healthLoss: baseStats.healthLoss,
        reward: baseStats.reward,
        ...(activePathSwap && activePathSwap.length > 0
          ? { pathSwap: activePathSwap }
          : {}),
        ...(speedRamp ? { speedRamp } : {}),
        ...(model ? { model } : {}),
        ...(hitFlash ? { hitFlash } : {}),
      },
    });
  }
  return queue;
};
