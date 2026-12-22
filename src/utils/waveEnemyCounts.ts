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

/**
 * Scales every group's `count` by the Reinforcements multiplier, rounded up.
 * The multiplier is identical for all groups, so the relative enemy mix is
 * preserved and the spawn cap stays meaningful. Always returns fresh group
 * objects: the caller mutates `count` while draining the queue.
 */
/**
 * Scales every group's `count` by the Reinforcements multiplier, rounded up.
 * The multiplier is identical for all groups, so the relative enemy mix is
 * preserved. Always returns fresh group objects: the caller mutates `count`
 * while draining the queue.
 */
export const applyWaveEnemyCountMultiplier = (
  groups: WaveEnemyGroup[],
  multiplier: number
): WaveEnemyGroup[] =>
  groups.map((group) => ({
    ...group,
    count: Math.ceil(group.count * multiplier),
  }));

/**
 * Reinforcements scales the per-group counts, but a wave is also bounded by a
 * spawn cap (`WaveConfig.totalEnemies`): the spawn loop only keeps the first
 * `cap` enemies of the queue. Because Reinforcements is a risk/reward upgrade,
 * its cap should scale with the same count multiplier — otherwise a cap-bound
 * wave (group counts already equal to `totalEnemies`) would not grow at all,
 * and the next-wave preview would show more enemies than actually spawn.
 *
 * Returns the (capped) groups and the total enemy count for a wave, given the
 * chosen enemy-upgrade stack. The spawn loop and the next-wave preview both
 * call this, so what the player is shown is what actually spawns.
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

/**
 * Reinforcements also speeds the wave up: each pick shaves seconds off every
 * group's `spawnInterval` (a per-wave reduction, not per-pick stacking — the
 * tier value is absolute). The result never drops below 0.1 s per spawn.
 */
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
  /** Portal (path index) the enemy emerges from; omitted for levels with a single path. */
  pathIndex?: number;
};

/**
 * Base-stat overrides for a level boss spawn: the boss's base stats (already
 * scaled for this appearance) plus the generic `PathSwap` rules granted to it
 * (already filtered for this appearance; absent = none). The boss re-assigns
 * onto each rule's `targetPathIndex` as its `pathProgress` crosses its
 * `atProgress` — the Sector 2 "Ferryman" boss uses this to cross the front.
 */
export type BossSpawnStats = {
  name: string;
  health: number;
  speed: number;
  size: number;
  healthLoss: number;
  reward: number;
  pathSwap?: { atProgress: number; targetPathIndex: number }[];
  speedRamp?: SpeedRampConfig;
  /** The boss's own body GLB (absent = the tank type's tankee model). */
  model?: { url: string; node: string };
  /** The boss's hit-flash tuning (absent = the shared defaults). */
  hitFlash?: HitFlashConfig;
};

export type WaveQueuePlanItem = {
  type: WaveEnemyGroup["type"];
  /** Delay from the wave's first spawn, in seconds. */
  delaySeconds: number;
  /** Portal (path index) the enemy emerges from (0 for single-portal levels). */
  pathIndex: number;
  /** The wave's enemy-upgrade stack (a copy; the queue items carry it as-is). */
  upgrades: EnemyUpgradeId[];
  /** Present when this queue item is the level boss. */
  boss?: BossSpawnStats;
};

/**
 * Expands enemy groups into the full spawn queue: exactly `sum(groups.count)`
 * enemies, each picking its group with weight = remaining count, and each
 * adding the picked group's `spawnInterval` (ms) to the previous enemy's
 * delay. The input groups are not mutated.
 *
 * `pathCount` is the number of portals the level has. A group that names a
 * `pathIndex` spawns its enemies only from that portal; a group without one
 * has its enemies distributed evenly across all portals (the remainder goes
 * to the earlier portals, so every portal still gets its fair share). The
 * returned items carry the resolved `pathIndex`, so the preview and the spawn
 * loop always agree on which portal throws which enemy. With a single portal
 * (the common case) the item carries no `pathIndex`, matching the legacy
 * shape.
 */
export const buildWaveSpawnQueue = (
  groups: WaveEnemyGroup[],
  pathCount = 1,
  random: () => number = Math.random
): WaveSpawnQueueItem[] => {
  const remaining = groups.map((group) => ({ ...group }));
  const totalCount = remaining.reduce((sum, group) => sum + group.count, 0);
  let remainingCount = totalCount;

  // Unassigned groups are split evenly across the portals: the k-th enemy
  // emitted from a group takes portal `k % pathCount`, so every portal gets
  // floor/ceil(count / pathCount) of that group no matter when its enemies
  // are drawn. This matches the next-wave preview, which computes the same
  // per-portal shares per group.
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
 * Builds the full spawn-queue plan for a wave: the enemy groups scaled by the
 * upgrade stack and spawn cap, expanded into individual items with resolved
 * delays (seconds) and portals, plus the level boss unshifted to the front on
 * boss waves. Returns `null` for an out-of-range wave or a missing wave
 * config. The boss joins the queue at delay 0 (before the regular units) and,
 * like any other enemy, inherits the wave's upgrade stack; each later
 * appearance is stronger (`bossHealthForWave` scales its base HP).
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

  // A mutable copy (the upgrade store hands out the stack as `readonly` and
  // the queue items carry it as-is).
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
    // A rule is active only from its `minAppearance`-th boss appearance
    // (1-based), so later appearances gain extra crosses without affecting
    // the earlier, simpler ones.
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
      // The boss always emerges from path 0 (the Ferryman's first cross then
      // goes 0 → targetPathIndex).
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
