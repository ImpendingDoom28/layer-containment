import { useCallback } from "react";
import { useWorld } from "koota/react";

import {
  setSelectedTowerSelector,
  setSelectedTowerTypeToPlaceSelector,
  useGameStore,
} from "../stores/useGameStore";
import {
  currentWaveSelector,
  enemiesKilledSelector,
  isLevelConfigLoadedSelector,
  levelLoadErrorSelector,
  moneySelector,
  resetLevelStateSelector,
  retryLevelLoadSelector,
  useLevelStore,
} from "../stores/useLevelStore";
import {
  resetLevelEnemyUpgradesSelector,
  useUpgradeStore,
} from "../stores/useUpgradeStore";
import {
  nextWaveReadySelector,
  setNextWaveReadySelector,
  setRevealSettledSelector,
  useWaveStore,
} from "../stores/useWaveStore";
import {
  Enemy,
  EnemyType,
  EnemyUpgradeId,
  TowerType,
} from "../types/game";
import { useEntityIds } from "../contexts/EntityIdContext";
import { towerActions } from "../ecs/actions/towerActions";
import { getTowersFromWorld } from "../ecs/selectors/towerSnapshots";
import { spawnLevelEnemy } from "../ecs/spawnLevelEnemy";

export const useLevelSystem = () => {
  const setNextWaveReady = useWaveStore(setNextWaveReadySelector);
  const setRevealSettled = useWaveStore(setRevealSettledSelector);
  const nextWaveReady = useWaveStore(nextWaveReadySelector);

  const resetLevelState = useLevelStore(resetLevelStateSelector);
  const currentWave = useLevelStore(currentWaveSelector);
  const money = useLevelStore(moneySelector);
  const enemiesKilled = useLevelStore(enemiesKilledSelector);
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);
  const levelLoadError = useLevelStore(levelLoadErrorSelector);
  const retryLevelLoad = useLevelStore(retryLevelLoadSelector);

  const setSelectedTower = useGameStore(setSelectedTowerSelector);
  const setSelectedTowerTypeToPlace = useGameStore(
    setSelectedTowerTypeToPlaceSelector
  );

  const resetLevelEnemyUpgrades = useUpgradeStore(
    resetLevelEnemyUpgradesSelector
  );

  const world = useWorld();

  const { getNextTowerId, getNextEnemyId, getNextProjectileId } =
    useEntityIds();

  const placeTower = useCallback(
    (gridX: number, gridZ: number, towerType: TowerType): boolean => {
      // The tower actions own the whole placement flow: they validate money +
      // blockage, spend the cost, raise the purchase receipt (the stats
      // actions' `moneySpentRequest`), and emit the `TOWER_PLACED` event —
      // all in one place. The world x/z are derived from the tile inside the
      // action (it reads `tileSize` from the game store itself).
      //
      // A tower placed while no wave is active (the build phase) is fully
      // refundable; `nextWaveReady` is true exactly then. The action spawns
      // the `IsTower` entity and mirrors it into the store's `towers` array.
      const entity = towerActions(world).placeTower(
        getNextTowerId(),
        towerType,
        gridX,
        gridZ,
        nextWaveReady
      );
      if (!entity) return false;

      // Keep the store mirror in sync (the world is the source of truth; the
      // view layer and the wave system read the array).
      useLevelStore.setState({ towers: getTowersFromWorld(world) });
      setSelectedTowerTypeToPlace(null);
      return true;
    },
    [
      world,
      getNextTowerId,
      nextWaveReady,
      setSelectedTowerTypeToPlace,
    ]
  );

  const removeTower = useCallback(
    (towerId: number) => {
      towerActions(world).removeTower(towerId);
      useLevelStore.setState({ towers: getTowersFromWorld(world) });
      setSelectedTower(null);
    },
    [world, setSelectedTower]
  );

  const sellTower = useCallback(
    (towerId: number) => {
      // The action refunds (full price when placed between waves, else the
      // standard fraction), raises `TOWER_SOLD` and destroys the entity.
      if (!towerActions(world).sellTower(towerId)) return;
      useLevelStore.setState({ towers: getTowersFromWorld(world) });
      // The sold tower's info panel must close: clear the selection.
      setSelectedTower(null);
    },
    [world, setSelectedTower]
  );

  const addEnemy = useCallback(
    (
      enemyType: EnemyType,
      applyUpgrades: EnemyUpgradeId[] = [],
      forcedPathIndex?: number
    ): Enemy | null =>
      spawnLevelEnemy(
        world,
        getNextEnemyId,
        enemyType,
        applyUpgrades,
        forcedPathIndex
      ),
    [world, getNextEnemyId]
  );

  const resetState = useCallback(() => {
    resetLevelState();
    getNextTowerId(true);
    getNextEnemyId(true);
    getNextProjectileId(true);
    resetLevelEnemyUpgrades();
    setNextWaveReady(true);
    setRevealSettled(true);
  }, [
    resetLevelState,
    getNextTowerId,
    getNextEnemyId,
    getNextProjectileId,
    resetLevelEnemyUpgrades,
    setNextWaveReady,
    setRevealSettled,
  ]);

  return {
    placeTower,
    removeTower,
    sellTower,

    addEnemy,

    resetState,

    money,
    enemiesKilled,
    currentWave,
    isLevelConfigLoaded,
    levelLoadError,
    retryLevelLoad,
  };
};

export type LevelSystem = ReturnType<typeof useLevelSystem>;
