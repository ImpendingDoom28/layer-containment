import type { World } from "koota";

import { MAIN_MENU_ENEMY_SPAWN_CONFIG } from "../../../constants/mainMenuSpawn";
import { isRevealSettled } from "../../utils/revealSettle";
import type { EnemyType } from "../../types/game";
import { enemyActions } from "../actions/enemyActions";
import { getLevel } from "../selectors/level";
import { spawnLevelEnemy } from "../spawnLevelEnemy";
import { AmbientSpawnState, IsAmbientSpawner } from "../traits/ambient";

const selectWeightedEnemyType = (
  enemyWeights: Record<EnemyType, number> | null
): EnemyType => {
  if (!enemyWeights) return "basic";

  const totalWeight = Object.values(enemyWeights).reduce(
    (sum, weight) => sum + weight,
    0
  );
  const random = Math.random() * totalWeight;

  let cumulativeWeight = 0;
  for (const [type, weight] of Object.entries(enemyWeights) as [
    EnemyType,
    number,
  ][]) {
    cumulativeWeight += weight;
    if (random < cumulativeWeight) {
      return type;
    }
  }

  return "basic";
};

/**
 * The main menu's ambient enemy spawner, as a stateless system: all of its
 * state lives on the `IsAmbientSpawner` entity's `AmbientSpawnState` (the last
 * spawn's simulation time). The menu streams backdrop enemies (no waves, no
 * portals), so it is driven by the menu scene's own frame loop — not the
 * session pipeline — because it must read the scene's pause-aware simulation
 * clock: the spawn interval and the comet-settle gate are both measured in
 * simulation seconds, and the gate compares against the same clock the portals'
 * own reveal runs on (a hidden tab freezes it, so neither the pacing nor the
 * gate drifts). `simulationTimeSeconds` is the scene's `getSimulationTime`
 * each frame.
 */
export const runMainMenuAmbientSpawnSystem = (
  world: World,
  simulationTimeSeconds: number,
  getNextEnemyId: () => number
): void => {
  const spawner = world.queryFirst(IsAmbientSpawner);
  if (!spawner) return;

  // Hold the ambient spawns until the level-load comet has struck and the
  // spawn portals have finished rising out of the scorch (the same gate the
  // wave system uses for wave 1); without it the first enemies spawn at the
  // first waypoint, in mid-air, before the portals are even on the ground.
  if (!isRevealSettled(world, simulationTimeSeconds)) return;

  const state = spawner.get(AmbientSpawnState)!;
  // `lastSpawnAt` is seeded at 0 (the default), so a fresh spawner measures the
  // interval from sim time 0 — the first spawn waits a full random interval,
  // exactly the scene's original `lastSpawnTime = 0`.
  const timeSinceLastSpawn = simulationTimeSeconds - state.lastSpawnAt;
  const spawnInterval =
    MAIN_MENU_ENEMY_SPAWN_CONFIG.spawnIntervalMin +
    Math.random() *
      (MAIN_MENU_ENEMY_SPAWN_CONFIG.spawnIntervalMax -
        MAIN_MENU_ENEMY_SPAWN_CONFIG.spawnIntervalMin);

  if (
    timeSinceLastSpawn < spawnInterval ||
    enemyActions(world).getLivingEnemyCount() >=
      MAIN_MENU_ENEMY_SPAWN_CONFIG.maxEnemies
  ) {
    return;
  }

  // The level's ambient-spawn weights are the level's static data (the
  // `IsLevel` entity); a level with no weights falls back to a single type.
  const level = getLevel(world);
  const enemyType = selectWeightedEnemyType(level?.enemyWeights ?? null);
  const enemy = spawnLevelEnemy(world, getNextEnemyId, enemyType);
  if (!enemy) return;

  spawner.set(AmbientSpawnState, { lastSpawnAt: simulationTimeSeconds });
};
