import { useRunStatus } from "@/app/hooks/useRunStatus";
import { FC, memo, useCallback } from "react";
import { useActions } from "koota/react";

import type { TileOccupancyMasks } from "../../game/level/tileOccupancy";
import type { CanyonWorldBBox } from "../../game/level/canyonBridges";
import { Tile } from "./Tile";
import { WaterSurface } from "./WaterSurface";
import { CanyonTile } from "./CanyonTile";
import { BoardPickSurface } from "../scenes/shared/BoardPickSurface";
import {
  selectedTowerTypeToPlaceSelector,
  tileSizeSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { TowerType } from "../../game/types/game";
import { useSelectedTower } from "../../app/hooks/useSelectedTower";
import { towerActions } from "../../game/ecs/actions/towerActions";
import { useSetHoveredTile } from "../../app/hooks/useSetHoveredTile";

type GridProps = {
  placeTower: (gridX: number, gridZ: number, towerType: TowerType) => void;
  occupancy: TileOccupancyMasks;
  /** The canyon's world bbox (null when the level has no canyons). */
  canyonBBox: CanyonWorldBBox | null;
};

/** Static per level: re-renders solely on hover/selection changes. */
export const Grid: FC<GridProps> = memo(({ placeTower, occupancy, canyonBBox }) => {
  const selectedTowerTypeToPlace = useGameStore(
    selectedTowerTypeToPlaceSelector
  );
  const gameStatus = useRunStatus();
  const selectedTower = useSelectedTower();
  const tileSize = useGameStore(tileSizeSelector);
  const { selectTower } = useActions(towerActions);
  const setHoveredTile = useSetHoveredTile();

  const onTileClick = useCallback(
    (gridX: number, gridZ: number) => {
      if (
        selectedTowerTypeToPlace &&
        (gameStatus === "playing" || gameStatus === "paused")
      ) {
        placeTower(gridX, gridZ, selectedTowerTypeToPlace);
      } else if (selectedTower) {
        selectTower(null);
      }
    },
    [
      selectedTowerTypeToPlace,
      gameStatus,
      selectedTower,
      placeTower,
      selectTower,
    ]
  );

  const canPlaceTower = useCallback(
    (isBlocked: boolean) => {
      if (!selectedTowerTypeToPlace) return false;
      if (isBlocked) return false;
      return true;
    },
    [selectedTowerTypeToPlace]
  );

  const onCellClick = useCallback(
    (cell: { gridX: number; gridZ: number }) =>
      onTileClick(cell.gridX, cell.gridZ),
    [onTileClick]
  );

  return (
    <group name="grid">
      {/* The board's only raycast target. */}
      <BoardPickSurface
        gridSize={occupancy.gridSize}
        tileSize={tileSize}
        canyonBBox={canyonBBox}
        onHoverCell={setHoveredTile}
        onCellClick={onCellClick}
      />
      {Array.from({ length: occupancy.gridSize }, (_, gridX) =>
        Array.from({ length: occupancy.gridSize }, (_, gridZ) => {
          const index = gridZ * occupancy.gridSize + gridX;
          const canPlace = canPlaceTower(false);

          if (occupancy.canyon[index] === 1) {
            return (
              <CanyonTile
                key={`${gridX}-${gridZ}`}
                gridX={gridX}
                gridZ={gridZ}
                gridSize={occupancy.gridSize}
                canyonBBox={canyonBBox!}
                isWater={occupancy.water[index] === 1}
              />
            );
          }

          if (occupancy.water[index] === 1) {
            return (
              <WaterSurface
                key={`${gridX}-${gridZ}`}
                gridX={gridX}
                gridZ={gridZ}
                waterVariantCode={occupancy.waterVariant[index]}
                canPlace={canPlace}
              />
            );
          }

          return (
            <Tile
              key={`${gridX}-${gridZ}`}
              gridX={gridX}
              gridZ={gridZ}
              canPlace={canPlace}
            />
          );
        })
      )}
    </group>
  );
});

Grid.displayName = "Grid";
