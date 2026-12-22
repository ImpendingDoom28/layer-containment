import { useCallback } from "react";
import { useActions, useWorld } from "koota/react";

import {
  isLevelConfigLoadedSelector,
  levelLoadErrorSelector,
  resetLevelStateSelector,
  retryLevelLoadSelector,
  useLevelStore,
} from "../stores/useLevelStore";
import { useQueryFirst, useTrait } from "koota/react";

import {
  IsWaveState,
  WaveReadiness,
} from "../ecs/traits/wave";
import { IsRun } from "../ecs/traits/gameRun";
import { Money } from "../ecs/traits/money";
import {
  Enemy,
  EnemyType,
  EnemyUpgradeId,
  TowerType,
} from "../types/game";
import { useEntityIds } from "../contexts/EntityIdContext";
import { towerActions } from "../ecs/actions/towerActions";
import { getEffectiveBalance } from "../ecs/actions/moneyActions";
import { spawnLevelEnemy } from "../ecs/spawnLevelEnemy";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  towerTypesSelector,
  useGameStore,
} from "../stores/useGameStore";

export const useLevelSystem = () => {
  // The wave system's derived view state lives on the world.
  const waveStateEntity = useQueryFirst(IsWaveState);
  const waveReadiness = useTrait(waveStateEntity, WaveReadiness);
  const nextWaveReady = waveReadiness?.nextWaveReady ?? true;

  // The run's money balance lives on the world (the run entity).
  const runEntity = useQueryFirst(IsRun);
  const money = useTrait(runEntity, Money)?.balance ?? 0;

  const resetLevelState = useLevelStore(resetLevelStateSelector);
  const isLevelConfigLoaded = useLevelStore(isLevelConfigLoadedSelector);
  const levelLoadError = useLevelStore(levelLoadErrorSelector);
  const retryLevelLoad = useLevelStore(retryLevelLoadSelector);

  const setSelectedTowerTypeToPlace = useGameStore(
    setSelectedTowerTypeToPlaceSelector
  );
  const selectedTowerTypeToPlace = useGameStore(
    selectedTowerTypeToPlaceSelector
  );
  const towerTypes = useGameStore(towerTypesSelector);

  const {
    placeTower: placeTowerAction,
    removeTower: removeTowerAction,
    sellTower: sellTowerAction,
    selectTower,
  } = useActions(towerActions);

  // `addEnemy` spawns through a plain helper that takes the world directly.
  const world = useWorld();

  const { getNextTowerId, getNextEnemyId, getNextProjectileId } =
    useEntityIds();

  const placeTower = useCallback(
    (gridX: number, gridZ: number, towerType: TowerType): boolean => {
      // The tower actions own the whole placement flow. A tower placed while
      // no wave is active (`nextWaveReady` true) is fully refundable.
      const entity = placeTowerAction(
        getNextTowerId(),
        towerType,
        gridX,
        gridZ,
        nextWaveReady
      );
      if (!entity) return false;

      // Keep the selection for consecutive placements unless the player can no
      // longer afford another one.
      if (
        selectedTowerTypeToPlace === towerType &&
        getEffectiveBalance(world) < (towerTypes?.[towerType]?.cost ?? 0)
      ) {
        setSelectedTowerTypeToPlace(null);
      }
      return true;
    },
    [
      placeTowerAction,
      getNextTowerId,
      nextWaveReady,
      world,
      selectedTowerTypeToPlace,
      setSelectedTowerTypeToPlace,
      towerTypes,
    ]
  );

  const removeTower = useCallback(
    (towerId: number) => {
      removeTowerAction(towerId);
      // Clear the selection so the destroyed tower's panel closes.
      selectTower(null);
    },
    [removeTowerAction, selectTower]
  );

  const sellTower = useCallback(
    (towerId: number) => {
      // The action refunds, raises `TOWER_SOLD`, and destroys the entity.
      if (!sellTowerAction(towerId)) return;
      // Clear the selection so the sold tower's panel closes.
      selectTower(null);
    },
    [sellTowerAction, selectTower]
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
    resetLevelState(world);
    getNextTowerId(true);
    getNextEnemyId(true);
    getNextProjectileId(true);
  }, [
    resetLevelState,
    getNextTowerId,
    getNextEnemyId,
    getNextProjectileId,
  ]);

  return {
    placeTower,
    removeTower,
    sellTower,

    addEnemy,

    resetState,

    money,
    isLevelConfigLoaded,
    levelLoadError,
    retryLevelLoad,
  };
};

export type LevelSystem = ReturnType<typeof useLevelSystem>;
