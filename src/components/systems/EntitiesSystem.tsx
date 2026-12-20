import { FC, memo, useCallback } from "react";
import { useActions, useQueryFirst, useTrait } from "koota/react";

import { TowerSystem } from "./TowerSystem";
import { Building } from "../entities/Building";
import { BuildingIdleAnimation } from "../entities/effects/BuildingIdleAnimation";
import { IsLevel, LevelBlockage, LevelBuildings } from "../../core/ecs/traits/level";
import { getTilePlacementState } from "../../utils/tilePlacement";
import { EffectSystem } from "./EffectSystem";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useGameSessionRuntime } from "./GameSessionSystem";
import { EnemySystem } from "./EnemySystem";
import { useTowerSnapshots } from "../../core/hooks/useTowerSnapshots";
import { useSelectedTower } from "../../core/hooks/useSelectedTower";
import { useHoveredTile } from "../../core/hooks/useHoveredTile";
import { towerActions } from "../../core/ecs/actions/towerActions";
import type { Tower as TowerInstance } from "../../core/types/game";

type EntitiesSystemProps = {
  onSellTower: ((towerId: number) => void) | null;
  /**
   * Whether placed towers play the placement drop on mount (default: yes).
   * Off for scenes whose towers are already deployed (the main menu).
   */
  playPlacementFX?: boolean;
  /**
   * Whether towers can be selected by click (default: yes). Off in the main
   * menu, whose ambient towers are not interactive.
   */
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

    // The level's statics live on the world's `IsLevel` entity now (the
    // simulation and the view read the same source): the buildings and the
    // precomputed tile blockage come off the level entity.
    const levelEntity = useQueryFirst(IsLevel);
    const buildings = useTrait(levelEntity, LevelBuildings) ?? [];
    const tileBlockage = useTrait(levelEntity, LevelBlockage) ?? null;
    const towers = useTowerSnapshots();
    // Hover is world state now: the pick surface writes the `HoveredTile`
    // trait on the world; this reads it back (no store mirror).
    const hoveredTile = useHoveredTile();

    // Static blockage is precomputed per level load; only the tower check is
    // dynamic, so this is an O(1) mask read plus a small tower scan.
    const hoveredTilePlacementState = hoveredTile
      ? getTilePlacementState({
          gridX: hoveredTile.gridX,
          gridZ: hoveredTile.gridZ,
          blockage: tileBlockage,
          towers,
        })
      : null;

    // Clicking the already-selected tower deselects it; selecting a different
    // one also closes the shop's pending placement (the original view-layer
    // part of the click handler).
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
        {/* One shared frame loop for every placed building's idle breathing
            (a gentle pulse on the emissive accents); each Building registers
            its rig with the driver on model load. */}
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
