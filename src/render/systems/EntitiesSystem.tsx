import { FC, memo, useCallback } from "react";
import { useActions, useQueryFirst, useTrait } from "koota/react";

import { TowerSystem } from "./TowerSystem";
import { Building } from "../entities/Building";
import { BuildingIdleAnimation } from "../entities/effects/BuildingIdleAnimation";
import { IsLevel, LevelBlockage, LevelBuildings } from "../../game/ecs/traits/level";
import { getTilePlacementState } from "../../game/level/tilePlacement";
import { EffectSystem } from "./EffectSystem";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { useGameSessionRuntime } from "./GameSessionSystem";
import { EnemySystem } from "./EnemySystem";
import { useTowerSnapshots } from "../../app/hooks/useTowerSnapshots";
import { useSelectedTower } from "../../app/hooks/useSelectedTower";
import { useHoveredTile } from "../../app/hooks/useHoveredTile";
import { towerActions } from "../../game/ecs/actions/towerActions";
import type { Tower as TowerInstance } from "../../game/types/game";

type EntitiesSystemProps = {
  onSellTower: ((towerId: number) => void) | null;
  /** Off for scenes whose towers are already deployed (the main menu). */
  playPlacementFX?: boolean;
  /** Off in the main menu, whose ambient towers are not interactive. */
  towerSelectable?: boolean;
};

export const EntitiesSystem: FC<EntitiesSystemProps> = memo(
  ({ onSellTower, playPlacementFX, towerSelectable = true }) => {
    const { InstancedProjectiles } = useGameSessionRuntime();
    const selectedTowerTypeToPlace = useGameStore(
      selectedTowerTypeToPlaceSelector
    );
    const setSelectedTowerTypeToPlace = useGameStore(
      setSelectedTowerTypeToPlaceSelector
    );

    const { selectTower } = useActions(towerActions);
    const selectedTower = useSelectedTower();

    // The level's statics live on the world's `IsLevel` entity.
    const levelEntity = useQueryFirst(IsLevel);
    const buildings = useTrait(levelEntity, LevelBuildings) ?? [];
    const tileBlockage = useTrait(levelEntity, LevelBlockage) ?? null;
    const towers = useTowerSnapshots();
    // The pick surface writes `HoveredTile` on the world; this reads it back.
    const hoveredTile = useHoveredTile();

    // Static blockage is precomputed; only the tower check is dynamic.
    const hoveredTilePlacementState = hoveredTile
      ? getTilePlacementState({
          gridX: hoveredTile.gridX,
          gridZ: hoveredTile.gridZ,
          blockage: tileBlockage,
          towers,
        })
      : null;

    // Selecting a different tower also closes the shop's pending placement.
    const onTowerClick = useCallback(
      (tower: TowerInstance) => {
        if (selectedTower?.id === tower.id) {
          selectTower(null);
        } else {
          selectTower(tower.id);
          setSelectedTowerTypeToPlace(null);
        }
      },
      [selectedTower, selectTower, setSelectedTowerTypeToPlace]
    );

    return (
      <>
        {/* One shared frame loop; each Building registers its rig on model load. */}
        <BuildingIdleAnimation />
        {buildings.map((building) => (
          <Building key={building.id} building={building} />
        ))}

        <EnemySystem />

        {InstancedProjectiles}

        <TowerSystem
          onSellTower={onSellTower}
          hoveredTile={hoveredTile}
          onTowerClick={towerSelectable ? onTowerClick : null}
          selectedTowerType={selectedTowerTypeToPlace}
          hoveredTilePlacementState={hoveredTilePlacementState}
          playPlacementFX={playPlacementFX}
        />

        <EffectSystem />
      </>
    );
  }
);

EntitiesSystem.displayName = "EntitiesSystem";
