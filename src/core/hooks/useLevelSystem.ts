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
  // The wave system's derived view state lives on the world now (the wave
  // system publishes it on the wave-state entity); the pause gate reads the
  // readiness flag through `useTrait` instead of the old wave store.
  const waveStateEntity = useQueryFirst(IsWaveState);
  const waveReadiness = useTrait(waveStateEntity, WaveReadiness);
  const nextWaveReady = waveReadiness?.nextWaveReady ?? true;

  // The run's money balance lives on the world (the run entity): the HUD reads
  // it through `useTrait` instead of the old level-store mirror.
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

  // `addEnemy` spawns through a plain (non-koota) helper that takes the world
  // directly, so the world itself is still needed here.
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
      // the `IsTower` entity; the view layer reads it straight from the world.
      const entity = placeTowerAction(
        getNextTowerId(),
        towerType,
        gridX,
        gridZ,
        nextWaveReady
      );
      if (!entity) return false;

      // The pending shop selection is intentionally kept after a successful
      // placement so several towers of the same type can be placed in a row —
      // unless the purchase left the player unable to afford another one:
      // the selection is dropped right away instead of dangling until the
      // player clicks the tile and eats a denial (the effective balance
      // already includes this placement's spend receipt).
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
      // The destroyed tower's info panel must close: clear the selection.
      selectTower(null);
    },
    [removeTowerAction, selectTower]
  );

  const sellTower = useCallback(
    (towerId: number) => {
      // The action refunds (full price when placed between waves, else the
      // standard fraction), raises `TOWER_SOLD` and destroys the entity.
      if (!sellTowerAction(towerId)) return;
      // The sold tower's info panel must close: clear the selection.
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
    // The wave system's derived view state (readiness) is world state now:
    // the wave-state entity is destroyed here (the level store's reset does
    // it) and the next run's first wave-system tick reseeds it ready.
    // The run's upgrade pick stack rides the `IsRun` entity (torn down with
    // the run), so no separate reset is needed.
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
