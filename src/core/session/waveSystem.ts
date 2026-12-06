import type { World } from "koota";

import { SLOW_MO_BEAT_SECONDS, SLOW_MO_RATE } from "../../constants/slowMo";
import { bossHealthForWave, isBossWave } from "../../utils/bossHp";
import { gameEvents } from "../../utils/eventEmitter";
import {
  applyEnemyUpgradeCounts,
  buildWaveSpawnQueue,
} from "../../utils/waveEnemyCounts";
import { getPortalNextEnemySizes } from "../../utils/portalNextEnemySize";
import { enemyActions } from "../ecs/actions/enemyActions";
import { getTowersFromWorld } from "../ecs/selectors/towerSnapshots";
import { IsTower, PlacedBetweenWaves, TowerGrid } from "../ecs/traits/tower";
import { spawnLevelEnemy } from "../ecs/spawnLevelEnemy";
import { useGameStore } from "../stores/useGameStore";
import { useLevelStore } from "../stores/useLevelStore";
import { useUpgradeStore } from "../stores/useUpgradeStore";
import { useWaveStore } from "../stores/useWaveStore";
import { GameEvent } from "../types/enums/events";
import type { EnemyType, EnemyUpgradeId } from "../types/game";
import { isRevealSettled } from "../utils/revealSettle";
import type { SimulationFrame } from "./types";

// The last-enemy slow-mo beat (wall time, `SLOW_MO_BEAT_SECONDS` at
// `SLOW_MO_RATE` of real time, see `constants/slowMo.ts`) is driven by the
// simulation clock's own dilation. During the beat, simulation time advances
// at `SLOW_MO_RATE`, so the beat adds exactly this much simulation time to
// the completion delay — the upgrade gate opens the moment the beat ends.
const SLOW_MO_COMPLETION_BUDGET_SECONDS = SLOW_MO_BEAT_SECONDS * SLOW_MO_RATE;

type BossSpawnStats = {
  name: string;
  health: number;
  speed: number;
  size: number;
  healthLoss: number;
  reward: number;
  /**
   * Generic `PathSwap` rules granted to the boss on spawn (already filtered
   * for this appearance; absent = none): the boss re-assigns onto each rule's
   * `targetPathIndex` as its `pathProgress` crosses its `atProgress` — the
   * Sector 2 "Ferryman" boss uses this to cross the front between the two
   * portal approaches.
   */
  pathSwap?: { atProgress: number; targetPathIndex: number }[];
};

type SpawnQueueItem = {
  type: EnemyType;
  delaySeconds: number;
  upgrades: EnemyUpgradeId[];
  pathIndex?: number;
  /**
   * Present when this queue item is the level boss. Carries the boss's base
   * stats (already scaled for this appearance) and the `IsBoss` tag; the
   * spawn applies them additively under the wave's upgrade stack.
   */
  boss?: BossSpawnStats;
};

export type WaveSystem = {
  startWave: () => void;
  tick: (frame: SimulationFrame) => void;
  getRemainingEnemiesInWave: () => number;
  reset: () => void;
};

type WaveSystemDependencies = {
  world: World;
  getNextEnemyId: () => number;
  winGame: () => void;
};

export const createWaveSystem = ({
  world,
  getNextEnemyId,
  winGame,
}: WaveSystemDependencies): WaveSystem => {
  let spawnQueue: SpawnQueueItem[] = [];
  let spawnQueueIndex = 0;
  let waveStartedAt: number | null = null;
  let waveClearedAt: number | null = null;
  let waveStarted = false;
  // The next wave's spawn queue, built once during the build phase (the
  // current wave has fully cleared but the next hasn't started yet — the
  // upgrade stack is final at that point). `startWave` reuses it so the
  // portals' "next enemy" preview (driven off this same queue) matches the
  // order the wave actually spawns in. Rebuilt only when the stack or the
  // wave changes (e.g. the player re-picks an upgrade in a reopened gate).
  let prebuiltQueue: SpawnQueueItem[] | null = null;
  let prebuiltQueueWave = 0;
  let prebuiltQueueStackKey = "";

  const stackKey = (stack: readonly EnemyUpgradeId[]) => stack.join("|");

  const getRemainingEnemyCount = () =>
    enemyActions(world).getRemainingEnemyCount();

  const reset = () => {
    spawnQueue = [];
    spawnQueueIndex = 0;
    waveStartedAt = null;
    waveClearedAt = null;
    waveStarted = false;
    prebuiltQueue = null;
    prebuiltQueueWave = 0;
    prebuiltQueueStackKey = "";
  };

  const buildQueueFor = (
    wave: number,
    stack: readonly EnemyUpgradeId[]
  ): SpawnQueueItem[] | null => {
    const { totalWaves, waveConfigs, pathWaypoints, boss } =
      useLevelStore.getState();
    if (wave <= 0 || wave > totalWaves) return null;
    const waveConfig = waveConfigs[wave - 1];
    if (!waveConfig) return null;

    // A mutable copy (the wave store hands out the stack as `readonly` and
    // the queue items carry it as-is).
    const waveUpgrades = [...stack];
    const availableEnemyTypes = applyEnemyUpgradeCounts(
      waveConfig.enemies,
      waveUpgrades,
      useGameStore.getState().enemyUpgrades,
      waveConfig.totalEnemies
    ).groups;

    const queue: SpawnQueueItem[] = buildWaveSpawnQueue(
      availableEnemyTypes,
      pathWaypoints.length
    ).map((item) => ({
      ...item,
      delaySeconds: item.delay / 1000,
      upgrades: waveUpgrades,
    }));

    // A boss wave: every `everyNthWave`-th wave (4, 8, 12, ...) the level
    // spawns its boss alongside the unchanged regular wave. The boss joins the
    // queue at t=0 (before the regular units) and, like any other enemy,
    // inherits the player's full current upgrade stack. Each later appearance
    // is stronger: its base HP is scaled by `hpGrowthPerAppearance` per
    // appearance, so the boss keeps scaling without a new mechanic.
    if (boss && isBossWave(boss, wave)) {
      const { baseStats, name, pathSwap } = boss;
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
        delaySeconds: 0,
        // The boss always emerges from path 0 (the Ferryman's first cross then
        // goes 0 → targetPathIndex).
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
        },
      });
    }
    return queue;
  };

  // Publish the per-portal body size of the next enemy each portal will
  // spawn from the (possibly still prebuilt) wave queue at the given index
  // (bosses excluded). The portals read this from the wave store and ease
  // their size to the specific enemy about to emerge.
  const publishPortalNextEnemySizes = (
    queue: SpawnQueueItem[],
    index: number
  ) => {
    const { pathWaypoints } = useLevelStore.getState();
    const { enemyTypes } = useGameStore.getState();
    if (pathWaypoints.length === 0) return;
    const enemySizes: Record<string, number> = {};
    for (const [type, config] of Object.entries(enemyTypes ?? {})) {
      enemySizes[type] = config.size;
    }
    useWaveStore
      .getState()
      .setPortalNextEnemySize(
        getPortalNextEnemySizes(
          queue,
          index,
          pathWaypoints.length,
          enemySizes
        )
      );
  };

  // Build the *next* wave's queue once, during the build phase — when the
  // current wave has fully cleared (`waveCleared`: queue drained, no living
  // enemies, the completion delay run) but the next hasn't started yet. That's
  // the window the player spends placing towers and picking the next wave's
  // upgrades, so the queue is built with the (final) upgrade stack. Called
  // from `tick`; cheap no-op once built, so it only re-runs (and re-publishes
  // the portals' next-enemy preview) when the stack or the wave changes.
  const ensureNextWaveBuilt = (currentWave: number) => {
    const { totalWaves } = useLevelStore.getState();
    // Build the *next* wave's queue during the build phase (the current wave
    // has fully cleared / no wave has started yet, but the next hasn't). At
    // wave 0 that's the initial build phase (preview wave 1 before it starts).
    const nextWave = currentWave + 1;
    if (nextWave <= 0 || nextWave > totalWaves) return;
    const stack = useUpgradeStore.getState().levelEnemyUpgradeStack;
    const key = stackKey(stack);
    if (
      prebuiltQueue &&
      prebuiltQueueWave === nextWave &&
      key === prebuiltQueueStackKey
    ) {
      return; // already built with this stack — the preview is current
    }
    const queue = buildQueueFor(nextWave, stack);
    if (!queue) return;
    prebuiltQueue = queue;
    prebuiltQueueWave = nextWave;
    prebuiltQueueStackKey = key;
    publishPortalNextEnemySizes(queue, 0);
  };

  const syncWave = () => useLevelStore.getState().currentWave;

  const startWave = () => {
    const { currentWave, totalWaves, pathWaypoints } = useLevelStore.getState();
    if (currentWave >= totalWaves) return;
    // Hold wave 1 until the comet reveal has settled on the ground. The HUD
    // button is the only start path and it is withheld while `revealSettled`
    // is false (`tick` keeps that in sync with the settle timer every frame),
    // but this early return also guards any programmatic start.
    if (currentWave === 0) {
      const { cometReveal, levelEnterRun } = useLevelStore.getState();
      const currentReveal =
        cometReveal && cometReveal.run === levelEnterRun ? cometReveal : null;
      // `armed` (comet in flight) is always blocked; after the impact, only
      // start once the portals have settled (`revealSettled`, maintained by
      // `tick`). The explicit `armed` check also closes the single frame
      // before the first `tick` in which `revealSettled` is still `true`.
      if (
        currentReveal &&
        (currentReveal.phase === "armed" ||
          !useWaveStore.getState().revealSettled)
      ) {
        return;
      }
    }
    if (currentWave > 0) {
      // A wave that has started but not yet finished its completion delay must
      // not be replaced: doing so would reset `waveStarted` and skip the
      // upgrade gate / win that runs when the delay elapses.
      if (waveStarted) return;
      if (spawnQueueIndex < spawnQueue.length) return;
      if (getRemainingEnemyCount() > 0) return;
    }

    const nextWave = currentWave + 1;
    useWaveStore.getState().setNextWaveReady(false);
    useLevelStore.getState().setCurrentWave(nextWave);
    // The build phase the towers were placed in is over: clear the
    // `PlacedBetweenWaves` tag from every tower entity (the full-price
    // refund flag), so they (and anything placed mid-wave) sell at the
    // standard fraction from here on.
    for (const entity of world.query(IsTower, PlacedBetweenWaves)) {
      entity.remove(PlacedBetweenWaves);
    }
    // Keep the store's mirror array in sync (the view layer reads it for
    // placement occupancy).
    useLevelStore.setState({ towers: getTowersFromWorld(world) });

    // The spawn queue was pre-built in the build phase (`ensureNextWaveBuilt`,
    // with the final upgrade stack) so the portals' next-enemy preview matches
    // the order the wave actually spawns in. Reuse it unless the stack changed
    // since (e.g. the last gate reopened), in which case rebuild with the
    // current stack and refresh the preview.
    const stack = useUpgradeStore.getState().levelEnemyUpgradeStack;
    const key = stackKey(stack);
    if (
      prebuiltQueue &&
      prebuiltQueueWave === nextWave &&
      key === prebuiltQueueStackKey
    ) {
      spawnQueue = prebuiltQueue;
    } else {
      const queue = buildQueueFor(nextWave, stack);
      if (!queue) return;
      prebuiltQueue = queue;
      prebuiltQueueWave = nextWave;
      prebuiltQueueStackKey = key;
      spawnQueue = queue;
    }
    spawnQueueIndex = 0;
    waveStartedAt = null;
    waveClearedAt = null;
    waveStarted = false;
    publishPortalNextEnemySizes(spawnQueue, 0);

    const waypoint = pathWaypoints[0]?.[0];
    gameEvents.emit(GameEvent.WAVE_STARTED, {
      waveNumber: nextWave,
      worldPosition: waypoint
        ? { x: waypoint.x, y: waypoint.y, z: waypoint.z }
        : { x: 0, y: 0, z: 0 },
    });
  };

  const tick = (frame: SimulationFrame) => {
    if (!frame.canResolveGameplay) return;
    if (useGameStore.getState().gameStatus !== "playing") return;

    const currentWave = syncWave();
    const { totalWaves } = useLevelStore.getState();
    // A cleared wave is only "ready" for the next one once its completion
    // delay has run (i.e. `waveStarted` has been cleared). While the delay is
    // pending, the player must not be offered the next wave — starting it
    // would skip the upgrade gate / win above.
    const waveCleared =
      spawnQueueIndex >= spawnQueue.length &&
      getRemainingEnemyCount() === 0 &&
      !waveStarted;
    const nextWaveReady =
      currentWave === 0 || (currentWave < totalWaves && waveCleared);
    if (useWaveStore.getState().nextWaveReady !== nextWaveReady) {
      useWaveStore.getState().setNextWaveReady(nextWaveReady);
    }
    // Wave 1 must not start until the comet reveal has settled on the ground
    // (the portals have finished rising out of the scorch). Tracked in the
    // wave store (not folded into `nextWaveReady`) so the "waiting for the
    // next wave" pause-blocking is unchanged while the comet is in flight.
    // Only relevant for the very first wave; once any wave has started the
    // reveal is long done.
    //
    // `revealedAt` is stamped on the scene's *view* clock (the FX runs at wall
    // time), so the gate compares against `viewTimeSeconds` — under the e2e
    // fast-forward the simulation clock outruns the view clock, and settling
    // on it would open wave 1 while the comet is still in flight. In
    // production the two clocks coincide, so the fallback keeps this exact.
    const revealSettled =
      currentWave === 0
        ? isRevealSettled(frame.viewTimeSeconds ?? frame.simulationTimeSeconds)
        : true;
    if (useWaveStore.getState().revealSettled !== revealSettled) {
      useWaveStore.getState().setRevealSettled(revealSettled);
    }

    // During the build phase (the current wave has cleared — queue drained, no
    // living enemies, the completion delay run — or no wave has started yet at
    // wave 0), build the next wave's queue so the portals can preview the
    // specific enemy about to emerge from each — and re-build it if the
    // upgrade stack changes (the player re-picks in a reopened gate). While a
    // wave is active the portals' preview must keep pointing at that wave's own
    // queue (published as it drains above), so the build is build-phase-only:
    // without the guard, the next wave's preview would clobber the active
    // wave's on its first tick. Called before the wave-0 early return so the
    // initial build phase works.
    if (currentWave === 0 || waveCleared) {
      ensureNextWaveBuilt(currentWave);
    }

    if (currentWave === 0 || currentWave > totalWaves) return;

    if (spawnQueueIndex >= spawnQueue.length) {
      if (waveStarted && getRemainingEnemyCount() === 0) {
        if (waveClearedAt === null) {
          waveClearedAt = frame.simulationTimeSeconds;
          useWaveStore.getState().bumpWaveClearedPulse();
        }
        // The 0.3s completion delay plus the slow-mo beat's simulation-time
        // budget, measured from the clear: the beat eases the world to
        // `SLOW_MO_RATE` for `SLOW_MO_BEAT_SECONDS`, during which
        // simulation time itself runs that slow, so the gate lands exactly
        // as the beat ends.
        if (
          waveClearedAt !== null &&
          frame.simulationTimeSeconds - waveClearedAt >
            0.3 + SLOW_MO_COMPLETION_BUDGET_SECONDS
        ) {
          waveStarted = false;
          if (currentWave < totalWaves) {
            const enemyUpgrades = useGameStore.getState().enemyUpgrades;
            if (enemyUpgrades && Object.keys(enemyUpgrades).length > 0) {
              // The Unstoppable (slow-resistance) upgrade only counters a slow
              // tower: offer it in the choice only when the player has placed
              // at least one, so a player is never rewarded for countering a
              // tower they never built.
              let hasSlowTower = false;
              world.query(IsTower, TowerGrid).readEach(([grid]) => {
                if (grid.type === "slow") hasSlowTower = true;
              });
              const allUpgradeIds = (
                Object.keys(enemyUpgrades) as EnemyUpgradeId[]
              ).filter((uid) => uid !== "slowResistance" || hasSlowTower);
              if (allUpgradeIds.length > 0) {
                useUpgradeStore.getState().openEnemyUpgradeGate(allUpgradeIds);
              }
            }
          } else {
            winGame();
          }
        }
      }
      return;
    }

    if (waveStartedAt === null) {
      waveStartedAt = frame.simulationTimeSeconds;
      waveStarted = true;
    }

    const nextSpawn = spawnQueue[spawnQueueIndex];
    const timeSinceWaveStart = frame.simulationTimeSeconds - waveStartedAt;
    if (nextSpawn && timeSinceWaveStart >= nextSpawn.delaySeconds) {
      spawnLevelEnemy(
        world,
        getNextEnemyId,
        nextSpawn.type,
        nextSpawn.upgrades,
        nextSpawn.pathIndex,
        nextSpawn.boss
          ? {
              name: nextSpawn.boss.name,
              health: nextSpawn.boss.health,
              speed: nextSpawn.boss.speed,
              size: nextSpawn.boss.size,
              healthLoss: nextSpawn.boss.healthLoss,
              reward: nextSpawn.boss.reward,
              isBoss: true,
              ...(nextSpawn.boss.pathSwap
                ? { pathSwap: { swaps: nextSpawn.boss.pathSwap } }
                : {}),
            }
          : undefined
      );
      spawnQueueIndex += 1;
      // The portal's "next enemy" is now the following queued enemy: refresh
      // the per-portal preview so the next portal adjusts to it right before
      // it emerges.
      publishPortalNextEnemySizes(spawnQueue, spawnQueueIndex);
    }
  };

  const getRemainingEnemiesInWave = () => {
    const { currentWave, totalWaves } = useLevelStore.getState();
    if (currentWave === 0 || currentWave > totalWaves) return 0;
    return spawnQueue.length - spawnQueueIndex + getRemainingEnemyCount();
  };

  return { startWave, tick, getRemainingEnemiesInWave, reset };
};
