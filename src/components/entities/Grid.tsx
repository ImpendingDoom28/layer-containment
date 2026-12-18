import { FC, memo, useCallback } from "react";
import { useActions } from "koota/react";

import type { TileOccupancyMasks } from "../../utils/tileOccupancy";
import type { CanyonWorldBBox } from "../../utils/canyonBridges";
import { Tile } from "./Tile";
import { WaterSurface } from "./WaterSurface";
import { CanyonTile } from "./CanyonTile";
import { BoardPickSurface } from "../scenes/shared/BoardPickSurface";
import {
  gameStatusSelector,
  selectedTowerTypeToPlaceSelector,
  tileSizeSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { TowerType } from "../../core/types/game";
import { useSelectedTower } from "../../core/hooks/useSelectedTower";
import { towerActions } from "../../core/ecs/actions/towerActions";
import { useSetHoveredTile } from "../../core/hooks/useSetHoveredTile";

type GridProps = {
  placeTower: (gridX: number, gridZ: number, towerType: TowerType) => void;
  occupancy: TileOccupancyMasks;
  /** The canyon's world bbox (null when the level has no canyons); canyon
      tiles sit at the basin floor derived from it. */
  canyonBBox: CanyonWorldBBox | null;
};

/**
 * The grid is static per level: the water/path occupancy masks arrive from
 * the parent (computed once per level load) and none of the remaining
 * subscriptions mutate per frame, so the grid re-renders solely on hover /
 * selection changes, never on tower shots or enemy kills.
 */
export const Grid: FC<GridProps> = memo(({ placeTower, occupancy, canyonBBox }) => {
  const selectedTowerTypeToPlace = useGameStore(
    selectedTowerTypeToPlaceSelector
  );
  const gameStatus = useGameStore(gameStatusSelector);
  const selectedTower = useSelectedTower();
  const tileSize = useGameStore(tileSizeSelector);
  const { selectTower } = useActions(towerActions);
  // Hover is world state now: the pick surface writes the `HoveredTile`
  // trait on the world (the overlays and tile tints read it back through
  // `useTrait`), so the grid no longer mirrors it through the level store.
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
      {/* The single pick surface: the board's only raycast target. Tiles no
          longer carry pointer handlers; the surface resolves the hovered /
          clicked cell analytically from the hit ray (see the component). */}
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
            // A canyon cell implies canyons exist, so the bbox is non-null.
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
            // Water cells render the animated surface (full or a partial
            // variant) through `WaterSurface`; everything else is land or
            // path through `Tile`.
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
