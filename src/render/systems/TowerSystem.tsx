import { FC, memo, useCallback, useMemo } from "react";
import { useActions } from "koota/react";

import { towerActions } from "../../game/ecs/actions/towerActions";
import { getEffectiveTowerCombatStats } from "../../game/mechanics/relayBuffs";
import type { Tower as TowerInstance, TowerType } from "../../game/types/game";
import type { TileData } from "../../game/types/utils";
import type { TilePlacementState } from "../../game/level/tilePlacement";
import { Tower } from "../entities/Tower";
import { TowerIdleAnimation } from "../entities/effects/TowerIdleAnimation";
import { GUITowerInfoPanel } from "../../ui/gui/GUITowerInfoPanel";
import {
  tileSizeSelector,
  towerTypesSelector,
  useGameStore,
} from "../../app/stores/useGameStore";
import { useLevelStatics } from "../../app/hooks/useLevelStatics";
import { useDisabledTowerIds } from "../../app/hooks/useDisabledTowerIds";
import { useSelectedTower } from "../../app/hooks/useSelectedTower";
import { useTowerSnapshots } from "../../app/hooks/useTowerSnapshots";
import { tileToWorldCoordinate } from "../../game/level/grid";
import { useGameSessionRuntime } from "./GameSessionSystem";

type TowerSystemProps = {
  onTowerClick: ((tower: TowerInstance) => void) | null;
  onSellTower: ((towerId: number) => void) | null;
  hoveredTile: TileData | null;
  hoveredTilePlacementState: TilePlacementState | null;
  selectedTowerType: TowerType | null;
  /** Whether placed towers play the placement drop on mount. */
  playPlacementFX?: boolean;
};

export const TowerSystem: FC<TowerSystemProps> = memo(
  ({
    onTowerClick,
    onSellTower,
    hoveredTile,
    selectedTowerType,
    hoveredTilePlacementState,
    playPlacementFX,
  }) => {
    const { registerTurretNode, hasTowerTarget } = useGameSessionRuntime();
    const { getLaserChargeStartedAt, getLaserFiredAt } = useActions(towerActions);

    const towerTypes = useGameStore(towerTypesSelector);
    const tileSize = useGameStore(tileSizeSelector);
    // Level statics come from the world's `IsLevel` entity.
    const { gridSize } = useLevelStatics();
    const towers = useTowerSnapshots();
    const selectedTower = useSelectedTower();
    const disabledTowerIds = useDisabledTowerIds();

    // Stable so `Tower`'s `onModelReady` callback identity does not churn.
    const onTurretNode = useCallback(
      (towerId: number, node: Parameters<typeof registerTurretNode>[1]) =>
        registerTurretNode(towerId, node),
      [registerTurretNode]
    );

    const combatStatsByTowerId = useMemo(() => {
      const map = new Map<number, { damage: number; range: number }>();
      if (!towerTypes) return map;
      for (const tower of towers) {
        map.set(
          tower.id,
          getEffectiveTowerCombatStats(tower, towers, towerTypes)
        );
      }
      return map;
    }, [towers, towerTypes]);

    const previewTower = useMemo(() => {
      if (!selectedTowerType || !hoveredTile) return null;

      const towerConfig = towerTypes?.[selectedTowerType];
      if (!towerConfig) return null;
      if (!hoveredTilePlacementState || hoveredTilePlacementState.isBlocked) {
        return null;
      }

      return {
        ...towerConfig,
        id: -1,
        type: selectedTowerType,
        gridX: hoveredTile.gridX,
        gridZ: hoveredTile.gridZ,
        x: tileToWorldCoordinate(hoveredTile.gridX, gridSize, tileSize),
        z: tileToWorldCoordinate(hoveredTile.gridZ, gridSize, tileSize),
        lastFireTime: 0,
      };
    }, [
      selectedTowerType,
      hoveredTile,
      towerTypes,
      hoveredTilePlacementState,
      gridSize,
      tileSize,
    ]);

    return (
      <>
        {/* One shared frame loop for every tower's idle motion. */}
        <TowerIdleAnimation
          hasTowerTarget={hasTowerTarget}
          getLaserChargeStartedAt={getLaserChargeStartedAt}
          getLaserFiredAt={getLaserFiredAt}
        />
        <group name="towers">
          {towers.map((tower) => {
            const effectiveStats = combatStatsByTowerId.get(tower.id) ?? {
              damage: tower.damage,
              range: tower.range,
            };
            return (
              <Tower
                key={tower.id}
                tower={tower}
                effectiveRange={effectiveStats.range}
                isSelected={selectedTower?.id === tower.id}
                onTowerClick={onTowerClick ?? undefined}
                onTurretNode={onTurretNode}
                playPlacementFX={playPlacementFX}
                disabled={disabledTowerIds.has(tower.id)}
                getLaserChargeStartedAt={getLaserChargeStartedAt}
              />
            );
          })}
        </group>

        {previewTower && towerTypes && (
          <Tower
            key="preview"
            tower={previewTower}
            effectiveRange={
              getEffectiveTowerCombatStats(
                previewTower,
                [...towers, previewTower],
                towerTypes
              ).range
            }
            isPreview={true}
            isInvalidPlacement={hoveredTilePlacementState?.isOnPath ?? false}
          />
        )}

        {selectedTower && (
          <GUITowerInfoPanel onSell={() => onSellTower?.(selectedTower.id)} />
        )}
      </>
    );
  }
);

TowerSystem.displayName = "TowerSystem";
