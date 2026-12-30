import type { World } from "koota";

import { MAIN_MENU_ENEMY_SPAWN_CONFIG } from "../../constants/mainMenuSpawn";
import { isRevealSettled } from "../../mechanics/revealSettle";
import type { EnemyType } from "../../types/game";
import { enemyActions } from "../actions/enemyActions";
import { getLevel } from "../selectors/level";
import { getGameplayEntityIds } from "../gameplayEntityIds";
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
 * Stateless system: state lives on `AmbientSpawnState`. Driven by the menu
 * scene's own frame loop (not the session pipeline) because it must read the
 * scene's pause-aware simulation clock — a hidden tab freezes it, so neither
 * the pacing nor the gate drifts.
 */
export const runMainMenuAmbientSpawnSystem = (
  world: World,
  simulationTimeSeconds: number
): void => {
  const spawner = world.queryFirst(IsAmbientSpawner);
  if (!spawner) return;

  // Hold until the comet struck and the portals rose out of the scorch; without
  // it, the first enemies spawn in mid-air.
  if (!isRevealSettled(world, simulationTimeSeconds)) return;

  const state = spawner.get(AmbientSpawnState)!;
  // Seeded at 0: a fresh spawner measures from sim time 0.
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

  // A level with no weights falls back to a single type.
  const level = getLevel(world);
  const enemyType = selectWeightedEnemyType(level?.enemyWeights ?? null);
  const enemy = spawnLevelEnemy(
    world,
    getGameplayEntityIds(world).enemy.getNextId,
    enemyType,
    [],
    undefined,
    undefined,
    Math.random
  );
  if (!enemy) return;

  spawner.set(AmbientSpawnState, { lastSpawnAt: simulationTimeSeconds });
};
